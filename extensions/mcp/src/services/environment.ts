import { extractJson, errorMessage, isRecord } from "../utils/json.js";
import { LarkCliClient } from "./lark-cli.js";
import type { CommandResult } from "../types.js";

export interface EnvironmentCheck {
  ok: boolean;
  text: string;
}

export async function checkEnvironment(client = new LarkCliClient()): Promise<EnvironmentCheck> {
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const nodeOk = nodeMajor >= 18;

  const version = await client.getVersion();
  const cliInstalled = !version.error && version.exitCode === 0;

  if (!cliInstalled) {
    return {
      ok: false,
      text: [
        "Environment check failed.",
        `Node.js: ${process.version} (${nodeOk ? "ok" : "requires >=18"})`,
        `lark-cli: not available (${formatCommandFailure(version)})`,
        "Install lark-cli, then run lark-cli auth login with the required scopes.",
      ].join("\n"),
    };
  }

  const authProbe = await client.probeUserWikiAccess();
  const authData = extractJson(authProbe.stdout || authProbe.stderr);
  const authOk = authProbe.exitCode === 0 && Boolean(authData) && authData?.ok !== false;
  const authMessage = authOk ? "user wiki access probe succeeded" : formatCommandFailure(authProbe);

  return {
    ok: nodeOk && authOk,
    text: [
      "Environment check completed.",
      `Node.js: ${process.version} (${nodeOk ? "ok" : "requires >=18"})`,
      `lark-cli: ${firstLine(version.stdout || version.stderr) || "installed"}`,
      `User auth/wiki access: ${authOk ? "ok" : "not ready"} (${authMessage})`,
    ].join("\n"),
  };
}

function formatCommandFailure(result: CommandResult): string {
  if (result.error?.code === "ENOENT") return "command not found";
  if (result.error) return result.error.message;
  if (result.timedOut) return "command timed out";

  const data = extractJson(result.stdout || result.stderr);
  if (isRecord(data?.error)) return errorMessage(data.error);
  if (typeof data?.error === "string") return data.error;
  return firstLine(result.stderr || result.stdout) || `exit code ${result.exitCode ?? "unknown"}`;
}

function firstLine(value: string): string {
  return value.trim().split(/\r?\n/, 1)[0] ?? "";
}
