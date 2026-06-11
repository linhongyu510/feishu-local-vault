import { mkdir } from "node:fs/promises";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { backupAllSpaces, backupWikiSpace } from "../services/backup.js";
import { checkEnvironment } from "../services/environment.js";
import type { LarkCliClient } from "../services/lark-cli.js";
import type { DriveFile, WikiNode, WikiNodeWithDepth, WikiSpace } from "../types.js";
import { errorMessage } from "../utils/json.js";

export interface WikiToolDependencies {
  client: LarkCliClient;
}

export function registerWikiTools(server: McpServer, deps: WikiToolDependencies): void {
  const { client } = deps;

  server.registerTool(
    "list_wiki_spaces",
    {
      description: "List all accessible Feishu/Lark wiki spaces, excluding system sample spaces.",
      inputSchema: {},
    },
    async () => {
      const spaces = await client.listSpaces();
      if (spaces.length === 0) {
        return textContent("No wiki spaces found. Confirm lark-cli is installed, authenticated, and has wiki:wiki:readonly scope.");
      }

      const lines = spaces.map(formatSpace);
      return textContent(`Found ${spaces.length} wiki spaces:\n\n${lines.join("\n")}`);
    },
  );

  server.registerTool(
    "list_wiki_nodes",
    {
      description: "List nodes in a wiki space. Recursive traversal is enabled by default.",
      inputSchema: {
        space_id: z.string().describe("Wiki space ID"),
        recursive: z.boolean().default(true).describe("Whether to recursively traverse child nodes"),
      },
    },
    async ({ space_id, recursive }) => {
      try {
        const nodes = recursive ? await client.collectAllNodes(space_id) : await client.listNodes(space_id);
        if (nodes.length === 0) {
          return textContent(`No document nodes found in wiki space ${space_id}.`);
        }

        const lines = nodes.map((node) => formatNode(node));
        return textContent(`Wiki space ${space_id} has ${nodes.length} nodes:\n\n${lines.join("\n")}`);
      } catch (error) {
        return textContent(`Failed to list wiki nodes: ${errorMessage(error)}`);
      }
    },
  );

  server.registerTool(
    "export_document",
    {
      description: "Export a single Feishu/Lark document to local disk.",
      inputSchema: {
        obj_token: z.string().describe("Document obj_token"),
        obj_type: z.enum(["docx", "doc", "sheet", "bitable", "slides"]).describe("Document type"),
        title: z.string().describe("Document title used as file name"),
        output_dir: z.string().describe("Absolute output directory"),
        overwrite: z.boolean().default(false).describe("Whether to overwrite existing files"),
      },
    },
    async ({ obj_token, obj_type, title, output_dir, overwrite }) => {
      await mkdir(output_dir, { recursive: true });
      const result = await client.exportDocument(obj_token, obj_type, title, output_dir, overwrite);

      if (result.ok) {
        return textContent(`Export succeeded: ${title}\nSaved path: ${result.saved || output_dir}`);
      }

      if (errorMessage(result.error, "").toLowerCase().includes("already exists")) {
        return textContent(`File already exists, skipped: ${title}. Set overwrite=true to replace it.`);
      }

      return textContent(`Export failed: ${title}\nError: ${errorMessage(result.error)}`);
    },
  );

  server.registerTool(
    "backup_wiki_space",
    {
      description: "Back up every exportable document in one wiki space to local disk.",
      inputSchema: {
        space_name: z.string().describe("Wiki space name or space_id"),
        output_dir: z.string().describe("Absolute backup output directory"),
        overwrite: z.boolean().default(false).describe("Whether to overwrite existing files"),
      },
    },
    async ({ space_name, output_dir, overwrite }) => {
      const result = await backupWikiSpace({
        spaceName: space_name,
        outputDir: output_dir,
        overwrite,
        client,
      });
      return textContent(result.text);
    },
  );

  server.registerTool(
    "backup_all_spaces",
    {
      description: "Back up all accessible wiki spaces to local disk. Optionally filter by one space name or ID.",
      inputSchema: {
        output_dir: z.string().describe("Absolute backup root directory"),
        overwrite: z.boolean().default(false).describe("Whether to overwrite existing files"),
        space_filter: z.string().optional().describe("Optional exact wiki space name or space_id filter"),
      },
    },
    async ({ output_dir, overwrite, space_filter }) => {
      const result = await backupAllSpaces({
        outputDir: output_dir,
        overwrite,
        spaceFilter: space_filter,
        client,
      });
      return textContent(result.text);
    },
  );

  server.registerTool(
    "check_drive_files",
    {
      description: "Search personal drive files that are not WIKI entries, helping detect content outside wiki spaces.",
      inputSchema: {},
    },
    async () => {
      const files = await client.searchDriveFiles();
      if (files.length === 0) {
        return textContent("No standalone drive files found. All detected documents appear to be covered by wiki spaces.");
      }

      const lines = files.map(formatDriveFile);
      return textContent(`Found ${files.length} standalone drive files:\n\n${lines.join("\n")}`);
    },
  );

  server.registerTool(
    "check_environment",
    {
      description: "Check local Node.js, lark-cli, and user wiki access readiness.",
      inputSchema: {},
    },
    async () => {
      const result = await checkEnvironment(client);
      return textContent(result.text);
    },
  );
}

function textContent(text: string) {
  return {
    content: [
      {
        type: "text" as const,
        text,
      },
    ],
  };
}

function formatSpace(space: WikiSpace): string {
  return `- ${space.name} (space_id: ${space.space_id}, type: ${space.space_type || "unknown"})`;
}

function formatNode(node: WikiNode | WikiNodeWithDepth): string {
  const depth = "depth" in node ? node.depth : 0;
  const indent = "  ".repeat(depth);
  const title = node.title || "(untitled)";
  const childInfo = "depth" in node ? "" : `, has_child: ${node.has_child}`;
  return `${indent}[${node.obj_type}] ${title} (node: ${node.node_token}, obj: ${node.obj_token}${childInfo})`;
}

function formatDriveFile(file: DriveFile): string {
  return `- [${file.entity_type}] ${file.title} (token: ${file.token}) ${file.url}`;
}
