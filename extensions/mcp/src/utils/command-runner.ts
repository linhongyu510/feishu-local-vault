import { spawn } from "node:child_process";

import type { CommandOptions, CommandResult, CommandRunner } from "../types.js";

const DEFAULT_TIMEOUT_MS = 30_000;

export function createCommandRunner(): CommandRunner {
  return {
    run(command: string, args: string[], options: CommandOptions = {}) {
      return runCommand(command, args, options);
    },
  };
}

export function runCommand(
  command: string,
  args: string[],
  options: CommandOptions = {},
): Promise<CommandResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    let settled = false;

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const finish = (result: Omit<CommandResult, "command" | "args" | "cwd" | "stdout" | "stderr" | "timedOut">) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        command,
        args,
        cwd: options.cwd,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        timedOut,
        ...result,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 1_000).unref();
    }, timeoutMs);
    timer.unref();

    child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({
        exitCode: null,
        signal: null,
        error: {
          code: error.code,
          message: error.message,
        },
      });
    });

    child.on("close", (exitCode, signal) => {
      finish({
        exitCode,
        signal,
      });
    });
  });
}
