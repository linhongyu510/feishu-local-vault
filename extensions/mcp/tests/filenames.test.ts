import test from "node:test";
import assert from "node:assert/strict";

import { safeFilename } from "../src/utils/filenames.js";

test("safeFilename removes path separators and shell-sensitive characters", () => {
  const value = safeFilename('Quarterly <Plan> "A/B" | draft?*', "tok123");

  assert.equal(value, "Quarterly__Plan___A_B____draft__");
  assert.doesNotMatch(value, /[<>:"/\\|?*]/);
});

test("safeFilename uses a stable fallback for blank titles", () => {
  assert.equal(safeFilename("   ", "abc"), "untitled_abc");
});
