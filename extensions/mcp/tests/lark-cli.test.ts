import test from "node:test";
import assert from "node:assert/strict";

import { LarkCliClient } from "../src/services/lark-cli.js";
import type { CommandOptions, CommandResult, CommandRunner } from "../src/types.js";

test("exportDocument uses cwd plus argument array instead of a shell command", async () => {
  const calls: Array<{ command: string; args: string[]; options?: CommandOptions }> = [];
  const runner: CommandRunner = {
    async run(command, args, options) {
      calls.push({ command, args, options });
      return result(command, args, options, {
        stdout: '{"ok":true,"data":{"saved_path":"Example.md"}}',
      });
    },
  };
  const client = new LarkCliClient(runner);

  const exported = await client.exportDocument("tok;rm -rf", "docx", 'A "bad" / title', "C:\\backup target", true);

  assert.equal(exported.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "lark-cli");
  assert.equal(calls[0].options?.cwd, "C:\\backup target");
  assert.deepEqual(calls[0].args.slice(0, 10), [
    "drive",
    "+export",
    "--as",
    "user",
    "--token",
    "tok;rm -rf",
    "--doc-type",
    "docx",
    "--file-extension",
    "markdown",
  ]);
  assert.equal(calls[0].args.includes("--overwrite"), true);

  const fileName = calls[0].args[calls[0].args.indexOf("--file-name") + 1];
  assert.doesNotMatch(fileName, /["/\\]/);
});

test("listSpaces filters system sample spaces", async () => {
  const runner: CommandRunner = {
    async run(command, args, options) {
      return result(command, args, options, {
        stdout: JSON.stringify({
          ok: true,
          data: {
            spaces: [
              { space_id: "real", name: "Team Wiki" },
              { space_id: "sample", name: "Wiki samples" },
              { space_id: "zh-sample", name: "示例知识库" },
            ],
          },
        }),
      });
    },
  };

  const client = new LarkCliClient(runner);
  const spaces = await client.listSpaces();

  assert.deepEqual(spaces, [{ space_id: "real", name: "Team Wiki" }]);
});

test("exportDocument reports missing lark-cli as a normal export failure", async () => {
  const runner: CommandRunner = {
    async run(command, args, options) {
      return result(command, args, options, {
        exitCode: null,
        error: { code: "ENOENT", message: "spawn lark-cli ENOENT" },
      });
    },
  };

  const client = new LarkCliClient(runner);
  const exported = await client.exportDocument("tok", "docx", "Title", "C:\\backup");

  assert.equal(exported.ok, false);
  assert.equal(exported.error, "lark-cli was not found in PATH");
});

function result(
  command: string,
  args: string[],
  options: CommandOptions | undefined,
  overrides: Partial<CommandResult> = {},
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
