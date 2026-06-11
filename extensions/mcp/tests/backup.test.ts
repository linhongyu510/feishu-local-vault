import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { backupWikiSpace, type BackupClient } from "../src/services/backup.js";

test("backupWikiSpace preserves nested wiki paths and summarizes skips and failures", async () => {
  const outputRoot = await mkdtemp(path.join(tmpdir(), "lark-wiki-backup-test-"));
  const exports: Array<{ title: string; outputDir: string }> = [];

  const client: BackupClient = {
    async listSpaces() {
      return [{ space_id: "space1", name: "Team Wiki" }];
    },
    async collectAllNodes() {
      return [
        {
          node_token: "parent",
          obj_token: "obj-parent",
          obj_type: "docx",
          title: "Parent",
          has_child: true,
          depth: 0,
        },
        {
          node_token: "child",
          obj_token: "obj-child",
          obj_type: "docx",
          title: "Child",
          has_child: true,
          parent_node_token: "parent",
          depth: 1,
        },
        {
          node_token: "grand",
          obj_token: "obj-grand",
          obj_type: "docx",
          title: "Grand",
          has_child: false,
          parent_node_token: "child",
          depth: 2,
        },
      ];
    },
    async exportDocument(_objToken, _objType, title, outputDir) {
      exports.push({ title, outputDir });
      if (title === "Child") return { ok: false, error: { message: "already exists" } };
      if (title === "Grand") return { ok: false, error: "permission denied" };
      return { ok: true, saved: path.join(outputDir, `${title}.md`) };
    },
  };

  try {
    const summary = await backupWikiSpace({
      spaceName: "Team Wiki",
      outputDir: outputRoot,
      client,
      delayMs: 0,
    });

    assert.equal(summary.total, 3);
    assert.equal(summary.success, 1);
    assert.equal(summary.skipped, 1);
    assert.equal(summary.failed, 1);
    assert.match(summary.text, /Skipped: 1/);
    assert.match(summary.text, /Failed: 1/);

    assert.deepEqual(exports, [
      { title: "Parent", outputDir: path.join(outputRoot, "Team_Wiki") },
      { title: "Child", outputDir: path.join(outputRoot, "Team_Wiki", "Parent") },
      { title: "Grand", outputDir: path.join(outputRoot, "Team_Wiki", "Parent", "Child") },
    ]);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});
