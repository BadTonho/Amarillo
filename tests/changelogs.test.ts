import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const { archiveChanges, buildChangelog } = require("../scripts/changelogs");

test("version changes archive pending notes once and preserve history", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "amarillo-changelog-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pending = path.join(root, "changelogs/unreleased/CHANGELOG.md");
  fs.mkdirSync(path.dirname(pending), { recursive: true });
  fs.mkdirSync(path.join(root, "vscode-extension"));
  fs.writeFileSync(pending, "- First");
  archiveChanges(root, "1.2.8", "1.2.9");
  assert.equal(fs.readFileSync(pending, "utf8"), "");
  assert.throws(() => archiveChanges(root, "1.2.9", "1.2.10"), /Preencha/);
  fs.writeFileSync(pending, "- Second");
  assert.throws(() => archiveChanges(root, "1.2.8", "1.2.9"), /EEXIST/);
  assert.throws(() => archiveChanges(root, "1.2.9", "1.2.7"), /greater/);
  archiveChanges(root, "1.2.9", "1.2.10");
  fs.writeFileSync(pending, "- Future");
  archiveChanges(root, "1.2.10", "1.2.10");
  assert.equal(fs.readFileSync(pending, "utf8"), "- Future");
  buildChangelog(root);
  assert.equal(fs.readFileSync(path.join(root, "vscode-extension/CHANGELOG.md"), "utf8"),
    "# Changelog\n\n## 1.2.10\n\n- Second\n\n## 1.2.9\n\n- First\n");
});
