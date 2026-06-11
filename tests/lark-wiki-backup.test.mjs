import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  MockLarkClient,
  backupAll,
  buildTargetDir,
  extractJson,
  parseArgs,
  safeFilename,
} from "../bin/lark-wiki-backup.mjs";

test("parseArgs supports repeated space filters and safety flags", () => {
  assert.deepEqual(parseArgs(["--space", "A", "--space", "B", "--overwrite", "--no-date-folder"]).spaceFilters, ["A", "B"]);
  assert.equal(parseArgs(["--delay-ms", "0"]).delayMs, 0);
});

test("safeFilename removes invalid local filename characters", () => {
  const value = safeFilename('Plan <Q1> "A/B" | draft?*', "tok123");
  assert.equal(value, "Plan__Q1___A_B____draft__");
  assert.doesNotMatch(value, /[<>:"/\\|?*]/);
});

test("extractJson parses JSON mixed with progress output", () => {
  assert.deepEqual(extractJson('progress\n{"ok":true,"data":{"name":"{x}"}}\n'), {
    ok: true,
    data: { name: "{x}" },
  });
});

test("buildTargetDir preserves the full ancestor chain", () => {
  const parent = { node_token: "p", title: "Parent" };
  const child = { node_token: "c", title: "Child", parent_node_token: "p" };
  const leaf = { node_token: "l", title: "Leaf", parent_node_token: "c" };
  const nodes = new Map([
    ["p", parent],
    ["c", child],
    ["l", leaf],
  ]);

  assert.equal(buildTargetDir("root", leaf, nodes), path.join("root", "Parent", "Child"));
});

test("backupAll runs a complete mock backup and writes nested files", async () => {
  const outputDir = await mkdtemp(path.join(tmpdir(), "lark-wiki-script-test-"));
  const mock = {
    spaces: [{ space_id: "space", name: "Demo Wiki" }],
    nodes: [
      {
        space_id: "space",
        node_token: "parent",
        obj_token: "doc_parent",
        obj_type: "docx",
        title: "Project Plan",
        has_child: true,
      },
      {
        space_id: "space",
        node_token: "child",
        obj_token: "sheet_child",
        obj_type: "sheet",
        title: "Budget Sheet",
        has_child: false,
        parent_node_token: "parent",
      },
      {
        space_id: "space",
        node_token: "file",
        obj_token: "file_token",
        obj_type: "file",
        title: "Attachment.pdf",
        has_child: false,
        parent_node_token: "parent",
      },
    ],
  };

  try {
    const summary = await backupAll({
      client: new MockLarkClient(mock),
      outputDir,
      overwrite: true,
      delayMs: 0,
      io: silentIo(),
    });

    assert.equal(summary.totalSpaces, 1);
    assert.equal(summary.totalNodes, 3);
    assert.equal(summary.exported, 3);
    assert.equal(summary.failed, 0);

    const parentFile = path.join(outputDir, "Demo_Wiki", "Project_Plan.md");
    const childFile = path.join(outputDir, "Demo_Wiki", "Project_Plan", "Budget_Sheet.xlsx");
    const attachmentFile = path.join(outputDir, "Demo_Wiki", "Project_Plan", "Attachment.pdf");
    assert.equal(existsSync(parentFile), true);
    assert.equal(existsSync(childFile), true);
    assert.equal(existsSync(attachmentFile), true);
    assert.match(await readFile(parentFile, "utf8"), /Mock export/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

function silentIo() {
  return {
    log() {},
    error() {},
  };
}
