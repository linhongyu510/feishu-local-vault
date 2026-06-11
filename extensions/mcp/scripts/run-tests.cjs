const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const testsRoot = path.join(__dirname, "..", "build-test", "tests");
const testFiles = collectTestFiles(testsRoot);

if (testFiles.length === 0) {
  console.error(`No test files found in ${testsRoot}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--test", ...testFiles], {
  stdio: "inherit",
  windowsHide: true,
});

process.exit(result.status ?? 1);

function collectTestFiles(dir) {
  if (!fs.existsSync(dir)) return [];

  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) return collectTestFiles(fullPath);
      return entry.isFile() && entry.name.endsWith(".test.js") ? [fullPath] : [];
    })
    .sort();
}
