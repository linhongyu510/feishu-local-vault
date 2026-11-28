#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { harvestImages } from "./lib/images.mjs";

const DEFAULT_DELAY_MS = 300;
const DEFAULT_TIMEOUT_MS = 30_000;
const EXPORT_TIMEOUT_MS = 60_000;
const PERSONAL_LIBRARY = {
  space_id: "my_library",
  name: "我的文档库",
  space_type: "personal",
};
const SAMPLE_SPACE_NAMES = ["示例知识库", "Wiki samples"];
const EXPORT_OPTIONS = {
  docx: { docType: "docx", fileExtension: "markdown", outputExtension: ".md" },
  doc: { docType: "doc", fileExtension: "markdown", outputExtension: ".md" },
  sheet: { docType: "sheet", fileExtension: "xlsx", outputExtension: ".xlsx" },
  bitable: { docType: "bitable", fileExtension: "base", outputExtension: ".base" },
  slides: { docType: "slides", fileExtension: "pptx", outputExtension: ".pptx" },
  file: { mode: "download", outputExtension: "" },
};

export async function main(argv = process.argv.slice(2), io = console) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    io.error(errorMessage(error));
    io.error("Run with --help for usage.");
    return 2;
  }

  if (options.help) {
    io.log(usage());
    return 0;
  }

  const client = options.mockData
    ? new MockLarkClient(await loadMockData(options.mockData))
    : new LarkCliClient({ bin: options.larkCliBin });

  const readiness = await checkEnvironment(client);
  io.log(readiness.text);

  if (options.checkOnly) return readiness.ok ? 0 : 2;
  if (!readiness.ok) {
    io.error("\nBackup stopped because the local environment is not ready.");
    io.error("Install/authenticate lark-cli, then run this command again.");
    return 2;
  }

  const outputRoot = path.resolve(options.output || path.join(process.cwd(), "backups", "weekly"));
  const outputDir = options.dateFolder ? path.join(outputRoot, dateStamp(new Date())) : outputRoot;

  const summary = await backupAll({
    client,
    outputDir,
    overwrite: options.overwrite,
    dryRun: options.dryRun,
    delayMs: options.delayMs,
    spaceFilters: options.spaceFilters,
    includePersonalLibrary: options.includePersonalLibrary,
    larkCliBin: options.larkCliBin,
    io,
  });

  const manifestPath = options.manifest
    ? path.resolve(options.manifest)
    : path.join(outputDir, "backup-manifest.json");

  if (!options.dryRun) {
    await mkdir(path.dirname(manifestPath), { recursive: true });
    await writeFile(manifestPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    io.log(`\nManifest saved: ${manifestPath}`);
  }

  io.log(`\n${formatSummary(summary)}`);
  return summary.failed > 0 ? 1 : 0;
}

export async function backupAll({
  client,
  outputDir,
  overwrite = false,
  dryRun = false,
  delayMs = DEFAULT_DELAY_MS,
  spaceFilters = [],
  includePersonalLibrary = false,
  fetchImpl,
  larkCliBin = "lark-cli",
  io = console,
}) {
  if (!dryRun) await mkdir(outputDir, { recursive: true });

  const listedSpaces = await client.listSpaces();
  const spaces = includePersonalLibrary ? [...listedSpaces, PERSONAL_LIBRARY] : listedSpaces;
  const selectedSpaces = spaceFilters.length > 0
    ? spaces.filter((space) => spaceFilters.some((filter) => matchesSpace(space, filter)))
    : spaces;

  const summary = {
    startedAt: new Date().toISOString(),
    outputDir,
    dryRun,
    overwrite,
    totalSpaces: selectedSpaces.length,
    totalNodes: 0,
    exported: 0,
    skipped: 0,
    failed: 0,
    spaces: [],
  };

  if (selectedSpaces.length === 0) {
    summary.failed = 1;
    summary.spaces.push({
      name: "(none)",
      space_id: "",
      totalNodes: 0,
      exported: 0,
      skipped: 0,
      failed: 1,
      errors: [`No wiki spaces matched: ${spaceFilters.join(", ") || "(all)"}`],
      files: [],
    });
    summary.finishedAt = new Date().toISOString();
    return summary;
  }

  for (const space of selectedSpaces) {
    io.log(`\n[space] ${space.name} (${space.space_id})`);
    const spaceResult = await backupSpace({
      client,
      outputDir,
      space,
      overwrite,
      dryRun,
      delayMs,
      fetchImpl,
      larkCliBin,
      io,
    });
    summary.totalNodes += spaceResult.totalNodes;
    summary.exported += spaceResult.exported;
    summary.skipped += spaceResult.skipped;
    summary.failed += spaceResult.failed;
    summary.spaces.push(spaceResult);
  }

  summary.finishedAt = new Date().toISOString();
  return summary;
}

export async function backupSpace({
  client,
  outputDir,
  space,
  overwrite,
  dryRun,
  delayMs,
  fetchImpl,
  larkCliBin = "lark-cli",
  io = console,
}) {
  const nodes = await client.collectAllNodes(space.space_id, delayMs);
  const nodesByToken = new Map(nodes.map((node) => [node.node_token, node]));
  const spaceDir = path.join(outputDir, safeFilename(space.name, space.space_id));

  const result = {
    name: space.name,
    space_id: space.space_id,
    totalNodes: nodes.length,
    exported: 0,
    skipped: 0,
    failed: 0,
    errors: [],
    files: [],
  };

  if (!dryRun) await mkdir(spaceDir, { recursive: true });

  for (const node of nodes) {
    const exportOptions = EXPORT_OPTIONS[node.obj_type];
    if (!exportOptions) {
      result.skipped++;
      result.files.push({
        title: node.title,
        obj_type: node.obj_type,
        status: "skipped",
        reason: `Unsupported type: ${node.obj_type}`,
      });
      io.log(`  - skip unsupported [${node.obj_type}] ${node.title || node.node_token}`);
      continue;
    }

    const targetDir = buildTargetDir(spaceDir, node, nodesByToken);
    const filename = safeFilename(node.title, node.obj_token);
    const displayPath = path.join(targetDir, `${filename}${exportOptions.outputExtension}`);

    if (dryRun) {
      result.skipped++;
      result.files.push({
        title: node.title,
        obj_type: node.obj_type,
        status: "dry-run",
        path: displayPath,
      });
      io.log(`  - dry-run [${node.obj_type}] ${node.title || node.node_token} -> ${displayPath}`);
      continue;
    }

    await mkdir(targetDir, { recursive: true });
    const exported = await client.exportDocument({
      objToken: node.obj_token,
      objType: node.obj_type,
      title: node.title,
      outputDir: targetDir,
      overwrite,
    });

    if (exported.ok) {
      result.exported++;
      const fileEntry = {
        title: node.title,
        obj_type: node.obj_type,
        status: "exported",
        path: exported.saved || displayPath,
      };

      // Markdown exports embed Feishu image URLs that expire ~1h after export.
      // Harvest them into a local _assets folder and rewrite the links.
      if (exportOptions.outputExtension === ".md") {
        try {
          const images = await harvestImages({ mdPath: displayPath, fetchImpl, larkCliBin });
          fileEntry.images = images;
          if (images.found > 0) {
            io.log(`    images: ${images.downloaded} downloaded, ${images.skipped} skipped, ${images.failed} failed of ${images.found}`);
          }
        } catch (error) {
          fileEntry.images = { found: 0, downloaded: 0, skipped: 0, failed: 0, error: errorMessage(error) };
        }
      }

      result.files.push(fileEntry);
      io.log(`  - exported [${node.obj_type}] ${node.title || node.node_token}`);
    } else if (isAlreadyExists(exported.error)) {
      result.skipped++;
      result.files.push({
        title: node.title,
        obj_type: node.obj_type,
        status: "skipped",
        reason: "already exists",
        path: displayPath,
      });
      io.log(`  - exists [${node.obj_type}] ${node.title || node.node_token}`);
    } else {
      result.failed++;
      const message = errorMessage(exported.error);
      result.errors.push(`${node.title || node.node_token}: ${message}`);
      result.files.push({
        title: node.title,
        obj_type: node.obj_type,
        status: "failed",
        reason: message,
      });
      io.error(`  - failed [${node.obj_type}] ${node.title || node.node_token}: ${message}`);
    }
  }

  return result;
}

export class LarkCliClient {
  constructor({ bin = "lark-cli", runner = runCommand } = {}) {
    this.bin = bin;
    this.runner = runner;
  }

  async version() {
    return this.runner(this.bin, ["--version"], { timeoutMs: 5_000 });
  }

  async listSpaces() {
    const result = await this.runner(this.bin, ["wiki", "+space-list", "--as", "user", "--format", "json"]);
    assertRunnable(result);
    const data = expectJson(result);
    const spaces = Array.isArray(data.data?.spaces) ? data.data.spaces : [];
    return spaces.filter((space) => !SAMPLE_SPACE_NAMES.some((name) => String(space.name || "").includes(name)));
  }

  async listNodes(spaceId, parentToken) {
    const args = ["wiki", "+node-list", "--as", "user", "--space-id", spaceId, "--format", "json"];
    if (parentToken) args.push("--parent-node-token", parentToken);
    const result = await this.runner(this.bin, args);
    assertRunnable(result);
    const data = expectJson(result);
    return Array.isArray(data.data?.nodes) ? data.data.nodes : [];
  }

  async collectAllNodes(spaceId, delayMs = DEFAULT_DELAY_MS, parentToken = undefined, depth = 0) {
    await sleep(delayMs);
    const nodes = await this.listNodes(spaceId, parentToken);
    const collected = [];
    for (const node of nodes) {
      collected.push({ ...node, depth });
      if (node.has_child) {
        collected.push(...await this.collectAllNodes(spaceId, delayMs, node.node_token, depth + 1));
      }
    }
    return collected;
  }

  async exportDocument({ objToken, objType, title, outputDir, overwrite }) {
    const exportOptions = EXPORT_OPTIONS[objType];
    if (!exportOptions) return { ok: false, error: `Unsupported type: ${objType}` };

    if (exportOptions.mode === "download") {
      const args = [
        "drive",
        "+download",
        "--as",
        "user",
        "--file-token",
        objToken,
        "--output",
        safeFilename(title, objToken),
      ];
      if (overwrite) args.push("--overwrite");

      const result = await this.runner(this.bin, args, { cwd: outputDir, timeoutMs: EXPORT_TIMEOUT_MS });
      if (result.error?.code === "ENOENT") return { ok: false, error: "lark-cli was not found in PATH" };
      if (result.timedOut) return { ok: false, error: "lark-cli download timed out" };

      const data = extractJson(result.stdout || result.stderr);
      if (!data) return { ok: false, error: `Failed to parse lark-cli output: ${firstLine(result.stderr || result.stdout)}` };

      return {
        ok: data.ok === true,
        saved: data.data?.saved_path || data.data?.path || path.join(outputDir, safeFilename(title, objToken)),
        error: data.error,
      };
    }

    const args = [
      "drive",
      "+export",
      "--as",
      "user",
      "--token",
      objToken,
      "--doc-type",
      exportOptions.docType,
      "--file-extension",
      exportOptions.fileExtension,
      "--file-name",
      safeFilename(title, objToken),
      "--output-dir",
      ".",
    ];
    if (overwrite) args.push("--overwrite");

    const result = await this.runner(this.bin, args, { cwd: outputDir, timeoutMs: EXPORT_TIMEOUT_MS });
    if (result.error?.code === "ENOENT") return { ok: false, error: "lark-cli was not found in PATH" };
    if (result.timedOut) return { ok: false, error: "lark-cli export timed out" };

    const data = extractJson(result.stdout || result.stderr);
    if (!data) return { ok: false, error: `Failed to parse lark-cli output: ${firstLine(result.stderr || result.stdout)}` };

    return {
      ok: data.ok === true,
      saved: data.data?.saved_path,
      error: data.error,
    };
  }
}

export class MockLarkClient {
  constructor(data) {
    this.spaces = data.spaces || [];
    this.nodes = data.nodes || [];
    // Optional override for markdown export body (title -> string). Used to
    // inject Feishu image links when testing the image harvester end-to-end.
    this.markdownBody = data.markdownBody || null;
  }

  async version() {
    return commandResult({ stdout: "mock-lark-cli 1.0.0\n" });
  }

  async listSpaces() {
    return this.spaces;
  }

  async listNodes(spaceId, parentToken) {
    return this.nodes.filter((node) => {
      if (node.space_id !== spaceId) return false;
      return parentToken ? node.parent_node_token === parentToken : !node.parent_node_token;
    });
  }

  async collectAllNodes(spaceId, _delayMs = 0, parentToken = undefined, depth = 0) {
    const nodes = await this.listNodes(spaceId, parentToken);
    const collected = [];
    for (const node of nodes) {
      collected.push({ ...node, depth });
      if (node.has_child) {
        collected.push(...await this.collectAllNodes(spaceId, 0, node.node_token, depth + 1));
      }
    }
    return collected;
  }

  async exportDocument({ objToken, objType, title, outputDir, overwrite }) {
    const exportOptions = EXPORT_OPTIONS[objType];
    if (!exportOptions) return { ok: false, error: `Unsupported type: ${objType}` };

    await mkdir(outputDir, { recursive: true });
    const saved = path.join(outputDir, `${safeFilename(title, objToken)}${exportOptions.outputExtension}`);
    if (!overwrite && existsSync(saved)) {
      return { ok: false, error: { message: "already exists" } };
    }
    const body = exportOptions.outputExtension === ".md" && this.markdownBody
      ? this.markdownBody(title || objToken)
      : `Mock export for ${title || objToken}\n`;
    await writeFile(saved, body, "utf8");
    return { ok: true, saved };
  }
}

export async function checkEnvironment(client) {
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const nodeOk = nodeMajor >= 18;
  const version = await client.version();
  const cliOk = !version.error && version.exitCode === 0;

  if (!nodeOk || !cliOk) {
    return {
      ok: false,
      text: [
        "Environment check failed.",
        `Node.js: ${process.version} (${nodeOk ? "ok" : "requires >=18"})`,
        `lark-cli: ${cliOk ? firstLine(version.stdout || version.stderr) : formatCommandFailure(version)}`,
      ].join("\n"),
    };
  }

  try {
    await client.listSpaces();
  } catch (error) {
    return {
      ok: false,
      text: [
        "Environment check failed.",
        `Node.js: ${process.version} (ok)`,
        `lark-cli: ${firstLine(version.stdout || version.stderr) || "installed"}`,
        `Wiki access: not ready (${errorMessage(error)})`,
      ].join("\n"),
    };
  }

  return {
    ok: true,
    text: [
      "Environment check passed.",
      `Node.js: ${process.version} (ok)`,
      `lark-cli: ${firstLine(version.stdout || version.stderr) || "installed"}`,
      "Wiki access: ok",
    ].join("\n"),
  };
}

export function parseArgs(argv) {
  const options = {
    output: "",
    overwrite: false,
    dryRun: false,
    dateFolder: true,
    includePersonalLibrary: false,
    spaceFilters: [],
    delayMs: DEFAULT_DELAY_MS,
    manifest: "",
    mockData: "",
    larkCliBin: "lark-cli",
    checkOnly: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    switch (arg) {
      case "-o":
      case "--output":
        options.output = requireValue(argv, ++index, arg);
        break;
      case "--space":
        options.spaceFilters.push(requireValue(argv, ++index, arg));
        break;
      case "--overwrite":
        options.overwrite = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--no-date-folder":
        options.dateFolder = false;
        break;
      case "--include-personal-library":
        options.includePersonalLibrary = true;
        break;
      case "--delay-ms":
        options.delayMs = Number(requireValue(argv, ++index, arg));
        if (!Number.isFinite(options.delayMs) || options.delayMs < 0) {
          throw new Error("--delay-ms must be a non-negative number");
        }
        break;
      case "--manifest":
        options.manifest = requireValue(argv, ++index, arg);
        break;
      case "--mock-data":
        options.mockData = requireValue(argv, ++index, arg);
        break;
      case "--lark-cli-bin":
        options.larkCliBin = requireValue(argv, ++index, arg);
        break;
      case "--check-only":
        options.checkOnly = true;
        break;
      case "-h":
      case "--help":
        options.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

export function safeFilename(title, token = "document") {
  const fallback = `untitled_${token || "document"}`;
  const cleaned = String(title || "")
    .normalize("NFC")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/[. ]+$/g, "")
    .replace(/^\.+$/g, "_");
  const base = cleaned || fallback;
  if (base.length <= 160) return base;
  return `${base.slice(0, 120)}_${String(token).slice(0, 32)}`;
}

export function extractJson(raw) {
  if (!raw?.trim()) return null;

  for (let start = raw.indexOf("{"); start !== -1; start = raw.indexOf("{", start + 1)) {
    const end = findJsonObjectEnd(raw, start);
    if (end === -1) continue;
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      continue;
    }
  }

  return null;
}

export function buildTargetDir(spaceDir, node, nodesByToken) {
  const ancestors = [];
  let parentToken = node.parent_node_token;
  while (parentToken) {
    const parent = nodesByToken.get(parentToken);
    if (!parent) break;
    ancestors.unshift(parent);
    parentToken = parent.parent_node_token;
  }
  return path.join(spaceDir, ...ancestors.map((ancestor) => safeFilename(ancestor.title, ancestor.node_token)));
}

export function formatSummary(summary) {
  const lines = [
    "Backup summary:",
    `  Spaces: ${summary.totalSpaces}`,
    `  Nodes: ${summary.totalNodes}`,
    `  Exported: ${summary.exported}`,
    `  Skipped: ${summary.skipped}`,
    `  Failed: ${summary.failed}`,
  ];

  for (const space of summary.spaces) {
    lines.push(`  - ${space.name}: exported ${space.exported}, skipped ${space.skipped}, failed ${space.failed}, total ${space.totalNodes}`);
    for (const error of space.errors || []) lines.push(`    error: ${error}`);
  }

  return lines.join("\n");
}

export async function loadMockData(filePath) {
  return JSON.parse(await readFile(path.resolve(filePath), "utf8"));
}

export async function cleanPathForTest(target) {
  await rm(target, { recursive: true, force: true });
}

function runCommand(command, args, { cwd, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    let settled = false;

    const child = spawn(command, args, {
      cwd,
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);
    timer.unref();

    const finish = (extra = {}) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(commandResult({
        command,
        args,
        cwd,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        timedOut,
        ...extra,
      }));
    };

    child.stdout?.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr?.on("data", (chunk) => stderrChunks.push(chunk));
    child.on("error", (error) => finish({ exitCode: null, signal: null, error: { code: error.code, message: error.message } }));
    child.on("close", (exitCode, signal) => finish({ exitCode, signal }));
  });
}

function commandResult(overrides = {}) {
  return {
    command: "",
    args: [],
    cwd: undefined,
    stdout: "",
    stderr: "",
    exitCode: 0,
    signal: null,
    timedOut: false,
    ...overrides,
  };
}

function assertRunnable(result) {
  if (result.error?.code === "ENOENT") throw new Error("lark-cli was not found in PATH");
  if (result.error) throw new Error(result.error.message);
  if (result.timedOut) throw new Error("lark-cli timed out");
}

function expectJson(result) {
  const data = extractJson(result.stdout || result.stderr);
  if (!data) throw new Error(`Failed to parse lark-cli JSON output: ${firstLine(result.stderr || result.stdout)}`);
  if (data.ok === false) throw new Error(errorMessage(data.error));
  return data;
}

function findJsonObjectEnd(raw, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < raw.length; index++) {
    const char = raw[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === "\"") inString = false;
      continue;
    }
    if (char === "\"") inString = true;
    else if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) return index;
    }
  }

  return -1;
}

function requireValue(argv, index, flag) {
  const value = argv[index];
  if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value`);
  return value;
}

function matchesSpace(space, filter) {
  return space.name === filter || space.space_id === filter;
}

function dateStamp(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function isAlreadyExists(error) {
  return errorMessage(error, "").toLowerCase().includes("already exists");
}

function formatCommandFailure(result) {
  if (result.error?.code === "ENOENT") return "not available (command not found)";
  if (result.error) return `error (${result.error.message})`;
  if (result.timedOut) return "timed out";
  return `exit code ${result.exitCode ?? "unknown"}: ${firstLine(result.stderr || result.stdout)}`;
}

function firstLine(value) {
  return String(value || "").trim().split(/\r?\n/, 1)[0] || "";
}

function errorMessage(error, fallback = "unknown error") {
  if (!error) return fallback;
  if (typeof error === "string") return error;
  if (typeof error.message === "string") return error.message;
  return JSON.stringify(error);
}

function sleep(ms) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function usage() {
  return `Usage:
  npm run backup -- --output "D:/Backups/LarkWiki"
  npm run backup -- --mock-data examples/mock-lark-data.json --output ./tmp/mock-backup --no-date-folder

Options:
  -o, --output <dir>              Backup root directory. Default: ./backups/weekly
      --space <name-or-id>        Back up only a matching wiki space. Can be repeated.
      --overwrite                 Replace existing exported files.
      --dry-run                   Traverse and print planned exports without writing documents.
      --no-date-folder            Write directly into output instead of output/YYYY-MM-DD.
      --include-personal-library  Also try the personal library pseudo-space my_library.
      --delay-ms <number>         Delay between node-list calls. Default: ${DEFAULT_DELAY_MS}.
      --manifest <file>           Manifest path. Default: <backup-dir>/backup-manifest.json.
      --mock-data <file>          Use local mock data and write mock export files.
      --lark-cli-bin <path>       lark-cli executable path. Default: lark-cli.
      --check-only                Only check Node.js, lark-cli, and wiki access.
  -h, --help                      Show this help.

Required lark-cli scopes:
  wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read
`;
}

const entrypoint = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entrypoint) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    console.error(errorMessage(error));
    process.exitCode = 1;
  });
}
