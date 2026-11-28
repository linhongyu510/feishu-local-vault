import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { harvestImages } from "../bin/lib/images.mjs";

const FEISHU_HOST = "https://internal-api-drive-stream.feishu.cn";
const urlFor = (code) => `${FEISHU_HOST}/space/api/box/stream/download/authcode/?code=${code}`;

// Build a standalone ArrayBuffer (own memory) from a byte list, so that
// Buffer.from(res.arrayBuffer()) always sees the exact magic bytes.
function ab(bytes) {
  const view = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) view[i] = bytes[i];
  return view.buffer;
}

const JPEG_BYTES = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46];
const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00];
const GIF_BYTES = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00];
const UNKNOWN_BYTES = [0x00, 0x01, 0x02, 0x03, 0x04, 0x05];

// fetchImpl keyed by the `code` query param -> { ok, bytes }
function fetchByCode(map) {
  return async (url) => {
    const code = new URL(url).searchParams.get("code");
    const entry = map.get(code);
    if (!entry) return { ok: false, status: 404 };
    return { ok: true, status: 200, arrayBuffer: async () => ab(entry) };
  };
}

async function makeMd(title, body) {
  const dir = await mkdtemp(path.join(tmpdir(), "img-harvest-"));
  const mdPath = path.join(dir, `${title}.md`);
  await writeFile(mdPath, body, "utf8");
  return { dir, mdPath };
}

test("harvestImages downloads images and rewrites links to local relative paths", async () => {
  const { dir, mdPath } = await makeMd("GAN", `# GAN\n\n![fig1](${urlFor("codeA")})\n\n![fig2](${urlFor("codeB")})\n`);
  const fetchImpl = fetchByCode(new Map([["codeA", JPEG_BYTES], ["codeB", PNG_BYTES]]));
  try {
    const stats = await harvestImages({ mdPath, fetchImpl });

    assert.equal(stats.found, 2);
    assert.equal(stats.downloaded, 2);
    assert.equal(stats.failed, 0);

    const rewritten = await readFile(mdPath, "utf8");
    assert.match(rewritten, /!\[fig1]\(GAN_assets\/[0-9a-f]{16}\.jpg\)/);
    assert.match(rewritten, /!\[fig2]\(GAN_assets\/[0-9a-f]{16}\.png\)/);
    assert.doesNotMatch(rewritten, /internal-api-drive-stream\.feishu\.cn/);

    const entries = readdirSync(path.join(dir, "GAN_assets"));
    assert.equal(entries.length, 2);
    assert.ok(entries.some((f) => f.endsWith(".jpg")));
    assert.ok(entries.some((f) => f.endsWith(".png")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("harvestImages detects GIF extension and falls back to .bin for unknown bytes", async () => {
  const { dir, mdPath } = await makeMd("Doc", `![g](${urlFor("g1")})\n![u](${urlFor("u1")})\n`);
  const fetchImpl = fetchByCode(new Map([["g1", GIF_BYTES], ["u1", UNKNOWN_BYTES]]));
  try {
    const stats = await harvestImages({ mdPath, fetchImpl });
    assert.equal(stats.downloaded, 2);
    const rewritten = await readFile(mdPath, "utf8");
    assert.match(rewritten, /Doc_assets\/[0-9a-f]{16}\.gif/);
    assert.match(rewritten, /Doc_assets\/[0-9a-f]{16}\.bin/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("harvestImages skips already-downloaded images on re-run", async () => {
  const { dir, mdPath } = await makeMd("Doc", `![fig](${urlFor("codeA")})\n`);
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: true, status: 200, arrayBuffer: async () => ab(JPEG_BYTES) };
  };
  try {
    const first = await harvestImages({ mdPath, fetchImpl });
    assert.equal(first.downloaded, 1);
    // Second run: md now points to local asset, so no Feishu URLs remain to harvest.
    const second = await harvestImages({ mdPath, fetchImpl });
    assert.equal(second.found, 0);
    assert.equal(calls, 1); // fetch only invoked on the first run
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("harvestImages records fetch failures without aborting other images", async () => {
  const { dir, mdPath } = await makeMd("Doc", `![ok](${urlFor("good")})\n![bad](${urlFor("bad")})\n`);
  const fetchImpl = async (url) => {
    const code = new URL(url).searchParams.get("code");
    if (code === "bad") return { ok: false, status: 500 };
    return { ok: true, status: 200, arrayBuffer: async () => ab(PNG_BYTES) };
  };
  try {
    const stats = await harvestImages({ mdPath, fetchImpl });
    assert.equal(stats.found, 2);
    assert.equal(stats.downloaded, 1);
    assert.equal(stats.failed, 1);

    const rewritten = await readFile(mdPath, "utf8");
    // successful image rewritten to local path; failed one left as original URL
    assert.match(rewritten, /Doc_assets\/[0-9a-f]{16}\.png/);
    assert.match(rewritten, /!\[bad]\(https:\/\/internal-api-drive-stream\.feishu\.cn/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("harvestImages leaves non-Feishu image links untouched", async () => {
  const body = `![ext](https://example.com/img.png)\n\n![feishu](${urlFor("c1")})\n`;
  const { dir, mdPath } = await makeMd("Doc", body);
  const fetchImpl = async () => ({ ok: true, status: 200, arrayBuffer: async () => ab(JPEG_BYTES) });
  try {
    const stats = await harvestImages({ mdPath, fetchImpl });
    assert.equal(stats.found, 1);
    const rewritten = await readFile(mdPath, "utf8");
    assert.match(rewritten, /!\[ext]\(https:\/\/example\.com\/img\.png\)/); // untouched
    assert.match(rewritten, /Doc_assets\/[0-9a-f]{16}\.jpg/); // feishu one localized
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// --- new feishu.cn/file/<token> format (docs +media-download) ---

const fileUrlFor = (token) => `https://feishu.cn/file/${token}`;

function cliDownloadByToken(map) {
  return async ({ token, cwd, output, bin }) => {
    const bytes = map.get(token);
    if (!bytes) return { ok: false };
    await mkdir(cwd, { recursive: true });
    const savedPath = path.join(cwd, output);
    const view = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) view[i] = bytes[i];
    await writeFile(savedPath, Buffer.from(view));
    return { ok: true, savedPath, bin };
  };
}

test("harvestImages downloads feishu.cn/file links via lark-cli and rewrites links", async () => {
  const { dir, mdPath } = await makeMd(
    "Hot100",
    `![a](${fileUrlFor("tokA")})\n![b](${fileUrlFor("tokB")})\n`,
  );
  const calls = [];
  const cliDownloadImpl = async (opts) => {
    calls.push(opts.token);
    return cliDownloadByToken(new Map([["tokA", PNG_BYTES], ["tokB", JPEG_BYTES]]))(opts);
  };
  try {
    const stats = await harvestImages({ mdPath, cliDownloadImpl, larkCliBin: "fake-cli" });
    assert.equal(stats.found, 2);
    assert.equal(stats.downloaded, 2);
    assert.equal(stats.failed, 0);
    assert.deepEqual(calls.sort(), ["tokA", "tokB"]);

    const rewritten = await readFile(mdPath, "utf8");
    assert.match(rewritten, /!\[a]\(Hot100_assets\/[0-9a-f]{16}\.png\)/);
    assert.match(rewritten, /!\[b]\(Hot100_assets\/[0-9a-f]{16}\.jpg\)/);
    assert.doesNotMatch(rewritten, /feishu\.cn\/file/);
    const entries = readdirSync(path.join(dir, "Hot100_assets"));
    assert.equal(entries.length, 2);
    assert.ok(entries.every((f) => !f.endsWith(".download")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("harvestImages supports www.feishu.cn/file links", async () => {
  const { dir, mdPath } = await makeMd("Doc", `![w](https://www.feishu.cn/file/tokW)\n`);
  try {
    const stats = await harvestImages({
      mdPath,
      cliDownloadImpl: cliDownloadByToken(new Map([["tokW", PNG_BYTES]])),
    });
    assert.equal(stats.downloaded, 1);
    const rewritten = await readFile(mdPath, "utf8");
    assert.match(rewritten, /Doc_assets\/[0-9a-f]{16}\.png/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("harvestImages records CLI failures without rewriting the link", async () => {
  const { dir, mdPath } = await makeMd("Doc", `![ok](${fileUrlFor("good")})\n![bad](${fileUrlFor("bad")})\n`);
  try {
    const stats = await harvestImages({
      mdPath,
      cliDownloadImpl: cliDownloadByToken(new Map([["good", PNG_BYTES]])),
    });
    assert.equal(stats.found, 2);
    assert.equal(stats.downloaded, 1);
    assert.equal(stats.failed, 1);
    const rewritten = await readFile(mdPath, "utf8");
    assert.match(rewritten, /!\[bad]\(https:\/\/feishu\.cn\/file\/bad\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("harvestImages skips already-downloaded file-format images", async () => {
  const { dir, mdPath } = await makeMd("Doc", `![fig](${fileUrlFor("t1")})\n`);
  const impl = cliDownloadByToken(new Map([["t1", PNG_BYTES]]));
  let calls = 0;
  const counting = async (opts) => { calls++; return impl(opts); };
  try {
    const first = await harvestImages({ mdPath, cliDownloadImpl: counting });
    assert.equal(first.downloaded, 1);
    const second = await harvestImages({ mdPath, cliDownloadImpl: counting });
    assert.equal(second.found, 0);
    assert.equal(calls, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
