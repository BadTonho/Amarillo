import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "node:path";
import * as fs from "node:fs";
const { readChangelog } = require("../../../vscode-extension/mcp/server");

test("MCP returns the versioned changelog first and respects its response limit", async () => {
  const root = path.resolve(__dirname, "../../..");
  const version = require("../../../amarillo-version.json").extensionVersion;
  const notes = fs.readFileSync(path.join(root, "changelogs", `v${version}`, "CHANGELOG.md"), "utf8");
  const result = await readChangelog(128, path.join(root, "vscode-extension"));
  assert.equal(result.ok, true);
  assert.equal(result.truncated, true);
  assert.ok(result.content.startsWith(`# Changelog\n\n## ${version}\n\n${notes.trim()}`.slice(0, 128)));
  assert.equal(result.content.length, 128);
});
