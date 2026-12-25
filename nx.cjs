const { spawnSync } = require("node:child_process");
const path = require("node:path");

const pathKey =
  Object.keys(process.env).find((key) => key.toLowerCase() === "path") || "PATH";
const currentPath = process.env[pathKey] || "";
// Nx strips normalized workspace node_modules paths before running package scripts.
// The equivalent dot-segment path remains available to those scripts in every project.
const localBin = [__dirname, ".", "node_modules", ".bin"].join(path.sep);
if (!currentPath.split(path.delimiter).includes(localBin)) {
  process.env[pathKey] = [localBin, currentPath].filter(Boolean).join(path.delimiter);
}

const result = spawnSync(
  process.execPath,
  [require.resolve("nx/bin/nx.js"), ...process.argv.slice(2)],
  { stdio: "inherit", env: process.env },
);

if (result.error) {
  console.error(result.error.message);
}
process.exit(result.status ?? 1);
