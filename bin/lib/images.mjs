import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

// Markdown exports embed Feishu images in two shapes:
//   1. legacy authcode stream URLs (expire ~1h after export)
//   2. current https://feishu.cn/file/<token> links (Drive file pages)
// Both must be localized immediately: the first expire, the second require auth.
const IMAGE_URL_RE =
  /!\[([^\]]*)\]\((https:\/\/(?:internal-api-drive-stream\.feishu\.cn\/[^)\s]+|(?:www\.)?feishu\.cn\/file\/[^)\s]+))\)/g;

const DOWNLOAD_TIMEOUT_MS = 20_000;
const CLI_DOWNLOAD_TIMEOUT_MS = 45_000;
const KNOWN_EXTENSIONS = [".jpg", ".png", ".gif", ".bin"];

// These are injected by outer harnesses (TRAE/hermes) and break lark-cli's
// local credential resolution. Clear them for child processes too.
const POISON_ENV_KEYS = [
  "HERMES_HOME",
  "LARKSUITE_CLI_USER_ACCESS_TOKEN",
  "LARKSUITE_CLI_APP_ID",
  "LARKSUITE_CLI_BRAND",
];

/**
 * Scan a freshly exported Markdown file for Feishu image links, download each
 * image binary into a per-document `_assets` folder, and rewrite the links to
 * point at the local copies.
 *
 * @param {object} options
 * @param {string} options.mdPath     Absolute path to the exported .md file.
 * @param {function} [options.fetchImpl] Injected fetch (defaults to global fetch).
 * @param {string} [options.larkCliBin] lark-cli executable path for media downloads.
 * @param {function} [options.cliDownloadImpl] Injected CLI downloader (for tests).
 * @returns {Promise<{found: number, downloaded: number, skipped: number, failed: number}>}
 */
export async function harvestImages({
  mdPath,
  fetchImpl = defaultFetch,
  larkCliBin = "lark-cli",
  cliDownloadImpl = defaultCliMediaDownload,
}) {
  const content = await readFile(mdPath, "utf8");
  const stats = { found: 0, downloaded: 0, skipped: 0, failed: 0 };

  const docName = path.basename(mdPath, ".md");
  const docDir = path.dirname(mdPath);
  const assetsDirName = `${docName}_assets`;
  const assetsDir = path.join(docDir, assetsDirName);

  const replacements = [];
  for (const match of content.matchAll(IMAGE_URL_RE)) {
    const alt = match[1];
    const url = match[2];
    stats.found++;

    const mediaToken = extractMediaToken(url);
    const stableKey = extractCode(url) || mediaToken || url;
    const hash = sha256Short(stableKey);
    const existing = findExistingAsset(assetsDir, hash);

    let filename;
    if (existing) {
      stats.skipped++;
      filename = existing;
    } else {
      const result = mediaToken
        ? await downloadViaCli({ token: mediaToken, assetsDir, hash, larkCliBin, cliDownloadImpl })
        : await downloadImage({ url, assetsDir, hash, fetchImpl });
      if (!result.ok) {
        stats.failed++;
        continue;
      }
      stats.downloaded++;
      filename = result.filename;
    }

    replacements.push({
      start: match.index,
      end: match.index + match[0].length,
      replacement: `![${alt}](${assetsDirName}/${filename})`,
    });
  }

  if (replacements.length > 0) {
    const rewritten = applyReplacements(content, replacements);
    await writeFile(mdPath, rewritten, "utf8");
  }

  return stats;
}

async function downloadImage({ url, assetsDir, hash, fetchImpl }) {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok) return { ok: false };
    const buffer = Buffer.from(await res.arrayBuffer());
    return await saveAsset({ assetsDir, hash, buffer });
  } catch {
    return { ok: false };
  }
}

async function downloadViaCli({ token, assetsDir, hash, larkCliBin, cliDownloadImpl }) {
  try {
    await mkdir(assetsDir, { recursive: true });
    const tmpName = `${hash}.download`;
    const result = await cliDownloadImpl({
      bin: larkCliBin,
      token,
      cwd: assetsDir,
      output: tmpName,
      timeoutMs: CLI_DOWNLOAD_TIMEOUT_MS,
    });
    if (!result?.ok) return { ok: false };

    const savedPath = result.savedPath || path.join(assetsDir, tmpName);
    if (!existsSync(savedPath)) return { ok: false };
    const buffer = await readFile(savedPath);
    const ext = detectExtension(buffer);
    const finalName = `${hash}${ext}`;
    if (path.basename(savedPath) !== finalName) {
      await rename(savedPath, path.join(assetsDir, finalName));
    }
    return { ok: true, filename: finalName };
  } catch {
    return { ok: false };
  }
}

async function saveAsset({ assetsDir, hash, buffer }) {
  const ext = detectExtension(buffer);
  await mkdir(assetsDir, { recursive: true });
  const filename = `${hash}${ext}`;
  await writeFile(path.join(assetsDir, filename), buffer);
  return { ok: true, filename };
}

function findExistingAsset(assetsDir, hash) {
  for (const ext of KNOWN_EXTENSIONS) {
    const filename = `${hash}${ext}`;
    if (existsSync(path.join(assetsDir, filename))) return filename;
  }
  return null;
}

function detectExtension(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return ".jpg";
  if (buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return ".png";
  if (buffer.length >= 4 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) return ".gif";
  return ".bin";
}

function extractCode(url) {
  try {
    return new URL(url).searchParams.get("code") || "";
  } catch {
    return "";
  }
}

function extractMediaToken(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "feishu.cn" && parsed.hostname !== "www.feishu.cn") return "";
    const match = parsed.pathname.match(/^\/file\/([^/]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  } catch {
    return "";
  }
}

function sha256Short(input) {
  return createHash("sha256").update(input).digest("hex").slice(0, 16);
}

// Apply non-overlapping replacements from the end backwards so earlier
// indices stay valid.
function applyReplacements(content, replacements) {
  const sorted = [...replacements].sort((a, b) => b.start - a.start);
  let result = content;
  for (const { start, end, replacement } of sorted) {
    result = result.slice(0, start) + replacement + result.slice(end);
  }
  return result;
}

function defaultFetch(url, options) {
  return fetch(url, options);
}

function cleanEnv() {
  const env = { ...process.env };
  for (const key of POISON_ENV_KEYS) delete env[key];
  return env;
}

/**
 * Download a document media token via lark-cli. The CLI rejects absolute
 * --output paths, so it runs with cwd=assetsDir and a relative filename.
 */
function defaultCliMediaDownload({ bin, token, cwd, output, timeoutMs }) {
  return new Promise((resolve) => {
    const args = [
      "docs", "+media-download",
      "--as", "user",
      "--token", token,
      "--output", `./${output}`,
      "--overwrite",
      "--format", "json",
    ];
    const child = spawn(bin, args, {
      cwd,
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: cleanEnv(),
    });
    const stdout = [];
    const stderr = [];
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);
    timer.unref();

    const finish = (ok, savedPath) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: ok && !timedOut, savedPath });
    };

    child.stdout?.on("data", (chunk) => stdout.push(chunk));
    child.stderr?.on("data", (chunk) => stderr.push(chunk));
    child.on("error", () => finish(false, null));
    child.on("close", (exitCode) => {
      if (exitCode !== 0 || timedOut) return finish(false, null);
      try {
        const text = Buffer.concat(stdout).toString("utf8");
        const payload = JSON.parse(text.slice(text.indexOf("{")));
        if (payload.ok !== true) return finish(false, null);
        finish(true, payload.data?.saved_path || path.join(cwd, output));
      } catch {
        finish(false, null);
      }
    });
  });
}
