export type ExportableObjectType = "docx" | "doc" | "sheet" | "bitable" | "slides";

export interface WikiSpace {
  space_id: string;
  name: string;
  space_type?: string;
  description?: string;
}

export interface WikiNode {
  node_token: string;
  obj_token: string;
  obj_type: string;
  title: string;
  has_child: boolean;
  parent_node_token?: string;
}

export interface WikiNodeWithDepth extends WikiNode {
  depth: number;
}

export interface DriveFile {
  title: string;
  entity_type: string;
  token: string;
  url: string;
}

export interface ExportError {
  type?: string;
  message?: string;
}

export interface ExportResult {
  ok: boolean;
  saved?: string;
  error?: ExportError | string;
  skipped?: boolean;
}

export interface CommandOptions {
  cwd?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface CommandResult {
  command: string;
  args: string[];
  cwd?: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  error?: {
    code?: string;
    message: string;
  };
}

export interface CommandRunner {
  run(command: string, args: string[], options?: CommandOptions): Promise<CommandResult>;
}
