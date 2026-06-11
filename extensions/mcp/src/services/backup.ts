import * as path from "node:path";

import { ensureDir } from "../utils/fs.js";
import { safeFilename } from "../utils/filenames.js";
import { errorMessage } from "../utils/json.js";
import { sleep } from "../utils/time.js";
import { LarkCliClient } from "./lark-cli.js";
import type { ExportResult, WikiNodeWithDepth, WikiSpace } from "../types.js";

export const PERSONAL_LIBRARY_SPACE: WikiSpace = {
  name: "我的文档库",
  space_id: "my_library",
  space_type: "personal",
};

export interface BackupClient {
  listSpaces(): Promise<WikiSpace[]>;
  collectAllNodes(spaceId: string): Promise<WikiNodeWithDepth[]>;
  exportDocument(
    objToken: string,
    objType: string,
    title: string,
    outputDir: string,
    overwrite?: boolean,
  ): Promise<ExportResult>;
}

export interface BackupOptions {
  outputDir: string;
  overwrite?: boolean;
  delayMs?: number;
  client?: BackupClient;
}

export interface BackupSpaceOptions extends BackupOptions {
  spaceName: string;
}

export interface BackupAllOptions extends BackupOptions {
  spaceFilter?: string;
}

export interface BackupSummary {
  total: number;
  success: number;
  skipped: number;
  failed: number;
  errors: string[];
  text: string;
}

export async function backupWikiSpace(options: BackupSpaceOptions): Promise<BackupSummary> {
  const client = options.client ?? new LarkCliClient();
  const spaces = await client.listSpaces();
  const space = spaces.find((item) => item.name === options.spaceName || item.space_id === options.spaceName);

  if (!space) {
    return {
      total: 0,
      success: 0,
      skipped: 0,
      failed: 0,
      errors: [],
      text: `Wiki space "${options.spaceName}" was not found. Call list_wiki_spaces first to inspect available spaces.`,
    };
  }

  return backupResolvedSpace(space, client, options);
}

export async function backupAllSpaces(options: BackupAllOptions): Promise<BackupSummary> {
  const client = options.client ?? new LarkCliClient();
  await ensureDir(options.outputDir);

  const spaces = [...(await client.listSpaces()), PERSONAL_LIBRARY_SPACE];
  const spaceFilter = options.spaceFilter;
  const selected = spaceFilter
    ? spaces.filter((space) => matchesSpaceFilter(space, spaceFilter))
    : spaces;

  if (selected.length === 0) {
    return {
      total: 0,
      success: 0,
      skipped: 0,
      failed: 0,
      errors: [],
      text: `No wiki spaces matched filter "${spaceFilter}".`,
    };
  }

  const lines: string[] = [];
  const errors: string[] = [];
  let total = 0;
  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (const space of selected) {
    try {
      const summary = await backupResolvedSpace(space, client, options);
      total += summary.total;
      success += summary.success;
      skipped += summary.skipped;
      failed += summary.failed;
      errors.push(...summary.errors.map((error) => `${space.name}: ${error}`));
      lines.push(`${space.name}: success ${summary.success}, failed ${summary.failed}, skipped ${summary.skipped}, total ${summary.total}`);
    } catch (error) {
      failed++;
      errors.push(`${space.name}: ${errorMessage(error)}`);
      lines.push(`${space.name}: error - ${errorMessage(error)}`);
    }
  }

  return {
    total,
    success,
    skipped,
    failed,
    errors,
    text: [
      "Full backup completed:",
      `  Total: ${total}`,
      `  Success: ${success}`,
      `  Skipped: ${skipped}`,
      `  Failed: ${failed}`,
      "",
      "Per-space details:",
      ...lines,
      ...(errors.length > 0 ? ["", "Errors:", ...errors] : []),
    ].join("\n"),
  };
}

export function buildNodeTargetDir(
  spaceDir: string,
  node: WikiNodeWithDepth,
  nodesByToken: Map<string, WikiNodeWithDepth>,
): string {
  const ancestors: WikiNodeWithDepth[] = [];
  let parentToken = node.parent_node_token;

  while (parentToken) {
    const parent = nodesByToken.get(parentToken);
    if (!parent) break;
    ancestors.unshift(parent);
    parentToken = parent.parent_node_token;
  }

  return path.join(
    spaceDir,
    ...ancestors.map((ancestor) => safeFilename(ancestor.title || "sub", ancestor.node_token)),
  );
}

async function backupResolvedSpace(
  space: WikiSpace,
  client: BackupClient,
  options: BackupOptions,
): Promise<BackupSummary> {
  await ensureDir(options.outputDir);
  const spaceDir = path.join(options.outputDir, safeFilename(space.name, space.space_id));
  await ensureDir(spaceDir);

  const nodes = await client.collectAllNodes(space.space_id);
  const nodesByToken = new Map(nodes.map((node) => [node.node_token, node]));
  const errors: string[] = [];
  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (const node of nodes) {
    await sleep(options.delayMs ?? 300);
    const targetDir = buildNodeTargetDir(spaceDir, node, nodesByToken);
    await ensureDir(targetDir);

    const result = await client.exportDocument(
      node.obj_token,
      node.obj_type,
      node.title,
      targetDir,
      options.overwrite ?? false,
    );

    if (result.ok) {
      success++;
    } else if (isAlreadyExists(result)) {
      skipped++;
    } else {
      failed++;
      errors.push(`${node.title || node.node_token}: ${errorMessage(result.error)}`);
    }
  }

  return {
    total: nodes.length,
    success,
    skipped,
    failed,
    errors,
    text: [
      `Wiki space "${space.name}" backup completed.`,
      `  Total: ${nodes.length}`,
      `  Success: ${success}`,
      `  Skipped: ${skipped}`,
      `  Failed: ${failed}`,
      ...(errors.length > 0 ? ["", "Errors:", ...errors] : []),
    ].join("\n"),
  };
}

function matchesSpaceFilter(space: WikiSpace, filter: string): boolean {
  return space.name === filter || space.space_id === filter || (space.space_type === "personal" && filter === PERSONAL_LIBRARY_SPACE.name);
}

function isAlreadyExists(result: ExportResult): boolean {
  const message = errorMessage(result.error, "");
  return result.skipped === true || message.toLowerCase().includes("already exists");
}
