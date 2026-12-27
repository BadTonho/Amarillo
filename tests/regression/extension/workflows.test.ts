import * as fs from "node:fs";
import * as path from "node:path";
import * as assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

test("CI and release are manual only and validation cannot package a VSIX", () => {
  const load = file => parse(fs.readFileSync(path.resolve(__dirname, "../../../.github/workflows", file), "utf8"));
  const ci = load("ci.yml");
  const release = load("release.yml");
  for (const workflow of [ci, release]) {
    assert.deepEqual(Object.keys(workflow.on), ["workflow_dispatch"]);
  }
  assert.equal(ci.permissions.contents, "read");
  assert.equal(release.on.workflow_dispatch.inputs.version.required, true);
  const scripts = require("../../../package.json").scripts;
  for (const script of ["test", "test:ci", "check", "build"]) {
    assert.doesNotMatch(scripts[script], /package:vsix|package-vsix|gh release/);
  }
  assert.doesNotMatch(JSON.stringify(ci.jobs), /package:vsix|gh release|package-vsix/);
  assert.equal(release.jobs.release.needs, "validate");
  assert.match(JSON.stringify(release.jobs.validate.steps), /npm run test:ci/);
  assert.doesNotMatch(JSON.stringify(release.jobs.validate.steps), /package:vsix|gh release/);
});
