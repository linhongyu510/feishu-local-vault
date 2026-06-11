import test from "node:test";
import assert from "node:assert/strict";

import { checkEnvironment } from "../src/services/environment.js";
import { LarkCliClient } from "../src/services/lark-cli.js";
import type { CommandOptions, CommandResult, CommandRunner } from "../src/types.js";

test("checkEnvironment explains when lark-cli is missing", async () => {
  const runner: CommandRunner = {
    async run(command, args, options) {
      return {
        command,
        args,
        cwd: options?.cwd,
        stdout: "",
        stderr: "",
        exitCode: null,
        signal: null,
        timedOut: false,
        error: { code: "ENOENT", message: "spawn lark-cli ENOENT" },
      };
    },
  };

  const result = await checkEnvironment(new LarkCliClient(runner));

  assert.equal(result.ok, false);
  assert.match(result.text, /lark-cli: not available/);
  assert.match(result.text, /command not found/);
});

test("checkEnvironment succeeds when version and wiki probe return JSON", async () => {
  const runner: CommandRunner = {
    async run(command, args, options) {
      if (args[0] === "--version") {
        return commandResult(command, args, options, { stdout: "lark-cli 1.0.0\n" });
      }
      return commandResult(command, args, options, { stdout: '{"ok":true,"data":{"spaces":[]}}' });
    },
  };

  const result = await checkEnvironment(new LarkCliClient(runner));

  assert.equal(result.ok, true);
  assert.match(result.text, /User auth\/wiki access: ok/);
});

test("checkEnvironment treats ok false JSON as not ready", async () => {
  const runner: CommandRunner = {
    async run(command, args, options) {
      if (args[0] === "--version") {
        return commandResult(command, args, options, { stdout: "lark-cli 1.0.0\n" });
      }
      return commandResult(command, args, options, {
        stdout: '{"ok":false,"error":{"message":"permission denied"}}',
      });
    },
  };

  const result = await checkEnvironment(new LarkCliClient(runner));

  assert.equal(result.ok, false);
  assert.match(result.text, /User auth\/wiki access: not ready/);
  assert.match(result.text, /permission denied/);
});

function commandResult(
  command: string,
  args: string[],
  options: CommandOptions | undefined,
  overrides: Partial<CommandResult>,
): CommandResult {
  return {
    command,
    args,
    cwd: options?.cwd,
    stdout: "",
    stderr: "",
    exitCode: 0,
    signal: null,
    timedOut: false,
    ...overrides,
  };
}
