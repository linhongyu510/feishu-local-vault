import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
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

test("backupAll harvests Feishu images end-to-end via markdownBody + fetchImpl", async () => {
  const outputDir = await mkdtemp(path.join(tmpdir(), "lark-wiki-img-e2e-"));
  const feishuUrl =
    "https://internal-api-drive-stream.feishu.cn/space/api/box/stream/download/authcode/?code=e2ecode";
  const mock = {
    spaces: [{ space_id: "s1", name: "ImgWiki" }],
    nodes: [
      {
        space_id: "s1",
        node_token: "n1",
        obj_token: "doc1",
        obj_type: "docx",
        title: "Photo Doc",
        has_child: false,
      },
    ],
    markdownBody: () => `# Photo Doc\n\n![pic](${feishuUrl})\n`,
  };
  const JPEG_BYTES = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10];
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => {
      const v = new Uint8Array(JPEG_BYTES.length);
      for (let i = 0; i < JPEG_BYTES.length; i++) v[i] = JPEG_BYTES[i];
      return v.buffer;
    },
  });

  try {
    const summary = await backupAll({
      client: new MockLarkClient(mock),
      outputDir,
      overwrite: true,
      delayMs: 0,
      fetchImpl,
      io: silentIo(),
    });

    assert.equal(summary.exported, 1);
    const mdPath = path.join(outputDir, "ImgWiki", "Photo_Doc.md");
    const content = await readFile(mdPath, "utf8");
    assert.match(content, /Photo_Doc_assets\/[0-9a-f]{16}\.jpg/);
    assert.doesNotMatch(content, /internal-api-drive-stream\.feishu\.cn/);

    const assetsDir = path.join(outputDir, "ImgWiki", "Photo_Doc_assets");
    assert.equal(existsSync(assetsDir), true);
    const entries = readdirSync(assetsDir);
    assert.equal(entries.length, 1);
    assert.ok(entries[0].endsWith(".jpg"));

    const fileEntry = summary.spaces[0].files.find((f) => f.title === "Photo Doc");
    assert.ok(fileEntry.images);
    assert.equal(fileEntry.images.found, 1);
    assert.equal(fileEntry.images.downloaded, 1);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("backupAll skips image harvesting in dry-run mode", async () => {
  const outputDir = await mkdtemp(path.join(tmpdir(), "lark-wiki-dryrun-"));
  const feishuUrl =
    "https://internal-api-drive-stream.feishu.cn/space/api/box/stream/download/authcode/?code=drycode";
  const mock = {
    spaces: [{ space_id: "s1", name: "DryWiki" }],
    nodes: [
      {
        space_id: "s1",
        node_token: "n1",
        obj_token: "doc1",
        obj_type: "docx",
        title: "Draft Doc",
        has_child: false,
      },
    ],
    markdownBody: () => `![pic](${feishuUrl})\n`,
  };
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls++;
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) };
  };

  try {
    const summary = await backupAll({
      client: new MockLarkClient(mock),
      outputDir,
      overwrite: true,
      dryRun: true,
      delayMs: 0,
      fetchImpl,
      io: silentIo(),
    });

    assert.equal(summary.dryRun, true);
    assert.equal(summary.exported, 0);
    assert.equal(summary.skipped, 1);

    // No files should have been written
    const mdPath = path.join(outputDir, "DryWiki", "Draft_Doc.md");
    assert.equal(existsSync(mdPath), false);
    const assetsDir = path.join(outputDir, "DryWiki", "Draft_Doc_assets");
    assert.equal(existsSync(assetsDir), false);
    assert.equal(fetchCalls, 0);

    const fileEntry = summary.spaces[0].files[0];
    assert.equal(fileEntry.status, "dry-run");
    assert.equal(fileEntry.images, undefined);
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
