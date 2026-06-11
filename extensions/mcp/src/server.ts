import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { LarkCliClient } from "./services/lark-cli.js";
import { registerWikiTools } from "./tools/wiki-tools.js";

export interface ServerDependencies {
  client: LarkCliClient;
}

export function createServer(deps: Partial<ServerDependencies> = {}): McpServer {
  const server = new McpServer({
    name: "lark-wiki-backup",
    version: "1.0.0",
  });

  registerWikiTools(server, {
    client: deps.client ?? new LarkCliClient(),
  });

  return server;
}
