import { createCommandRunner } from "../utils/command-runner.js";
import { extractJson, isRecord } from "../utils/json.js";
import { safeFilename } from "../utils/filenames.js";
import { sleep } from "../utils/time.js";
import type {
  CommandResult,
  CommandRunner,
  DriveFile,
  ExportResult,
  WikiNode,
  WikiNodeWithDepth,
  WikiSpace,
} from "../types.js";

const DEFAULT_BIN = process.env.LARK_CLI_BIN || "lark-cli";
const SAMPLE_SPACE_NAMES = ["示例知识库", "Wiki samples"];

export class LarkCliClient {
  constructor(
    private readonly runner: CommandRunner = createCommandRunner(),
    private readonly bin: string = DEFAULT_BIN,
  ) {}

  async listSpaces(): Promise<WikiSpace[]> {
    const result = await this.run(["wiki", "+space-list", "--as", "user", "--format", "json"]);
    const data = extractJson(outputText(result));
    const spaces = arrayFromData<WikiSpace>(data, "spaces");
    return spaces.filter((space) => !SAMPLE_SPACE_NAMES.some((name) => space.name.includes(name)));
  }

  async listNodes(spaceId: string, parentToken?: string): Promise<WikiNode[]> {
    const args = ["wiki", "+node-list", "--as", "user", "--space-id", spaceId, "--format", "json"];
    if (parentToken) args.push("--parent-node-token", parentToken);

    const result = await this.run(args);
    const data = extractJson(outputText(result));
    return arrayFromData<WikiNode>(data, "nodes");
  }

  async collectAllNodes(
    spaceId: string,
    parentToken?: string,
    depth = 0,
    delayMs = 200,
  ): Promise<WikiNodeWithDepth[]> {
    await sleep(delayMs);
    const nodes = await this.listNodes(spaceId, parentToken);
    const result: WikiNodeWithDepth[] = [];

    for (const node of nodes) {
      result.push({ ...node, depth });
      if (node.has_child) {
        const children = await this.collectAllNodes(spaceId, node.node_token, depth + 1, delayMs);
        result.push(...children);
      }
    }

    return result;
  }

  async exportDocument(
    objToken: string,
    objType: string,
    title: string,
    outputDir: string,
    overwrite = false,
  ): Promise<ExportResult> {
    const exportOptions = getExportOptions(objType);
    if (!exportOptions) {
      return { ok: false, error: `unsupported type: ${objType}` };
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

    const result = await this.run(args, { cwd: outputDir, timeoutMs: 60_000 });
    if (result.error) return commandErrorResult(result);
    if (result.timedOut) return { ok: false, error: "lark-cli export timed out" };

    const data = extractJson(outputText(result));
    if (!data) return { ok: false, error: "failed to parse lark-cli JSON output" };

    const payload = isRecord(data.data) ? data.data : undefined;
    return {
      ok: data.ok === true,
      saved: typeof payload?.saved_path === "string" ? payload.saved_path : undefined,
      error: isRecord(data.error) ? data.error : typeof data.error === "string" ? data.error : undefined,
    };
  }

  async searchDriveFiles(): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken = "";
    let hasMore = true;
    let pageCount = 0;

    while (hasMore && pageCount < 100) {
      pageCount++;
      const args = ["drive", "+search", "--as", "user", "--mine", "--format", "json"];
      if (pageToken) args.push("--page-token", pageToken);

      const result = await this.run(args);
      const data = extractJson(outputText(result));
      const payload = isRecord(data?.data) ? data.data : undefined;
      const items = Array.isArray(payload?.items) ? payload.items : [];

      for (const item of items) {
        if (!isRecord(item) || item.entity_type === "WIKI") continue;
        files.push({
          title: typeof item.title === "string" ? item.title : "",
          entity_type: typeof item.entity_type === "string" ? item.entity_type : "",
          token: typeof item.token === "string" ? item.token : "",
          url: typeof item.url === "string" ? item.url : "",
        });
      }

      hasMore = Boolean(payload?.has_more && payload.page_token);
      pageToken = typeof payload?.page_token === "string" ? payload.page_token : "";
    }

    return files;
  }

  async getVersion(): Promise<CommandResult> {
    return this.run(["--version"], { timeoutMs: 5_000 });
  }

  async probeUserWikiAccess(): Promise<CommandResult> {
    return this.run(["wiki", "+space-list", "--as", "user", "--format", "json"], { timeoutMs: 15_000 });
  }

  private run(args: string[], options = {}): Promise<CommandResult> {
    return this.runner.run(this.bin, args, options);
  }
}

export function getExportOptions(objType: string): { docType: string; fileExtension: string } | null {
  switch (objType) {
    case "docx":
    case "doc":
      return { docType: objType, fileExtension: "markdown" };
    case "sheet":
      return { docType: "sheet", fileExtension: "xlsx" };
    case "bitable":
      return { docType: "bitable", fileExtension: "base" };
    case "slides":
      return { docType: "slides", fileExtension: "pptx" };
    default:
      return null;
  }
}

function outputText(result: CommandResult): string {
  return result.stdout || result.stderr || "";
}

function commandErrorResult(result: CommandResult): ExportResult {
  if (result.error?.code === "ENOENT") {
    return { ok: false, error: "lark-cli was not found in PATH" };
  }
  return { ok: false, error: result.error?.message || "failed to run lark-cli" };
}

function arrayFromData<T>(data: Record<string, unknown> | null, key: string): T[] {
  const payload = isRecord(data?.data) ? data.data : undefined;
  const value = payload?.[key];
  return Array.isArray(value) ? (value as T[]) : [];
}
