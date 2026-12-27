"use strict";

const esbuild = require("esbuild");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");

async function main() {
  // The VSIX does not include node_modules. Bundle the ZIP reader with the updater.
  const license = fs.readFileSync(path.join(repoRoot, "node_modules", "fflate", "LICENSE"), "utf8");
  await esbuild.build({
    entryPoints: [path.join(repoRoot, "vscode-extension-src", "updates.ts")],
    outfile: path.join(repoRoot, "vscode-extension", "updates.js"),
    bundle: true,
    platform: "node",
    target: "node18",
    banner: { js: `/*! fflate\n${license}\n*/` },
    format: "cjs"
  });
  await esbuild.build({
    entryPoints: [path.join(repoRoot, "vscode-extension-src", "mcp", "server.ts")],
    outfile: path.join(repoRoot, "vscode-extension", "mcp", "server.js"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    sourcemap: false,
    logLevel: "silent"
  });

  process.stdout.write("[bundle-extension-mcp] bundled vscode-extension/mcp/server.js\n");
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exit(1);
});
