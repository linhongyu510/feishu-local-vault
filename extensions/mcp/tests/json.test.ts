import test from "node:test";
import assert from "node:assert/strict";

import { extractJson } from "../src/utils/json.js";

test("extractJson parses JSON object mixed with progress output", () => {
  const raw = 'progress...\n{"ok":true,"data":{"value":"{not a brace}"}}\nmore logs';

  assert.deepEqual(extractJson(raw), {
    ok: true,
    data: {
      value: "{not a brace}",
    },
  });
});

test("extractJson returns null when no balanced JSON object exists", () => {
  assert.equal(extractJson("progress only { not-json"), null);
});
