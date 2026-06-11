const fs = require("node:fs");
const path = require("node:path");

const entrypoint = path.join(__dirname, "..", "build", "index.js");

if (process.platform !== "win32" && fs.existsSync(entrypoint)) {
  fs.chmodSync(entrypoint, 0o755);
}
