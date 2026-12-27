import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { createProject } from "../../fixtures/project";
const { readLocalProjectState, writeStudioProjectStateAsync } = require("../../../src/daemon/project");

test("Studio create, rename and delete preserve ignored files and opaque model assets", async () => {
  const { project, mount, expected } = createProject(3, {
    syncBlacklist: [{ id: "private", path: "ReplicatedStorage.Private", name: "Private", className: "Folder" }]
  });
  for (const name of ["Private", "Vehicle"]) fs.mkdirSync(path.join(mount, name));
  const ignored = path.join(mount, "Private", "Keep.luau");
  const asset = path.join(mount, "Vehicle", "Legacy.rbxm");
  const binary = Buffer.from([0, 1, 255, 128, 42]);
  fs.writeFileSync(ignored, "return 'local'");
  fs.writeFileSync(asset, binary);
  fs.writeFileSync(path.join(mount, "Vehicle", "init.meta.json"), JSON.stringify({
    className: "Model", modelDescriptor: true, modelData: { descriptorVersion: 1, children: [] }
  }));
  const snapshot = readLocalProjectState(project);
  const group = snapshot.mounts[0];
  assert.ok(!group.children.some(node => node.name === "Private"));
  assert.ok(group.children.find(node => node.name === "Vehicle").modelDescriptor);
  group.children = group.children.filter(node => node.name !== "Module1");
  const renamed = group.children.find(node => node.name === "Module0");
  renamed.name = "Renamed";
  group.children.push({ name: "Added", className: "ModuleScript", fileKind: "module", ext: ".luau",
    source: "return 999", properties: {}, children: [] });
  await writeStudioProjectStateAsync(project, snapshot);
  for (const name of ["Module0", "Module1"]) assert.equal(fs.existsSync(path.join(mount, name + ".luau")), false);
  for (const [name, source] of [["Renamed", expected.get("Module0")], ["Module2", expected.get("Module2")], ["Added", "return 999"]]) {
    assert.equal(fs.readFileSync(path.join(mount, name + ".luau"), "utf8"), source);
  }
  assert.equal(fs.readFileSync(ignored, "utf8"), "return 'local'");
  assert.deepEqual(fs.readFileSync(asset), binary);
  assert.ok(readLocalProjectState(project).mounts[0].children.find(node => node.name === "Vehicle").modelDescriptor);
});
