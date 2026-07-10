import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Matches markdown image embeds whose URL points at Feishu's drive-stream
// authcode endpoint. These URLs expire ~1h after export, so images must be
// downloaded immediately and the link rewritten to a local relative path.
const IMAGE_URL_RE =
  /!\[([^\]]*)\]\((https:\/\/internal-api-drive-stream\.feishu\.cn\/[^)]+)\)/g;

const DOWNLOAD_TIMEOUT_MS = 20_000;
const KNOWN_EXTENSIONS = [".jpg", ".png", ".gif", ".bin"];

/**
 * Scan a freshly exported Markdown file for Feishu image links, download each
 * image binary into a per-document `_assets` folder, and rewrite the links to
 * point at the local copies.
 *
 * @param {object} options
 * @param {string} options.mdPath     Absolute path to the exported .md file.
 * @param {function} [options.fetchImpl] Injected fetch (defaults to global fetch).
 * @returns {Promise<{found: number, downloaded: number, skipped: number, failed: number}>}
 */
export async function harvestImages({ mdPath, fetchImpl = defaultFetch }) {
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

    const stableKey = extractCode(url) || url;
    const hash = sha256Short(stableKey);
    const existing = findExistingAsset(assetsDir, hash);

    let filename;
    if (existing) {
      stats.skipped++;
      filename = existing;
    } else {
      const result = await downloadImage({ url, assetsDir, hash, fetchImpl });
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
    const ext = detectExtension(buffer);
    await mkdir(assetsDir, { recursive: true });
    const filename = `${hash}${ext}`;
    await writeFile(path.join(assetsDir, filename), buffer);
    return { ok: true, filename };
  } catch {
    return { ok: false };
  }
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
