import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { createProject } from "../fixtures/project";
const { PluginRobloxApp } = require("../../src/daemon/app");
const { readLocalProjectState } = require("../../src/daemon/project");
const { CURRENT_PLUGIN_VERSION, AMARILLO_PROTOCOL_VERSION } = require("../../src/daemon/version");
const { invoke } = require("../helpers/daemon-workspace");

test("lost Studio client reconnects before initial acknowledgement and stale edits never replace local files", async () => {
  const { root, mount, project } = createProject(8);
  const app = new PluginRobloxApp({ workspaceRoot: root });
  app.refreshWorkspace();
  const connect = async () => {
    const response = await invoke(app, "POST", "/connection/accept", {
      studioInstanceId: "simulated", placeId: 0, truthSource: "pc",
      pluginVersion: CURRENT_PLUGIN_VERSION, pluginProtocolVersion: AMARILLO_PROTOCOL_VERSION
    });
    assert.equal(response.statusCode, 200);
    return response.payload.session;
  };
  const takeApply = id => app.dequeueCommands(id).commands.find(cmd => cmd.type === "apply_project_tree");
  const first = await connect();
  const lost = takeApply(first.id);
  assert.equal(lost.type, "apply_project_tree");
  // The first client disappears without acknowledging its pending command.
  const file = path.join(mount, "Module0.luau");
  fs.writeFileSync(file, "return 'new local version'");
  const second = await connect();
  assert.equal(app.sessions.size, 1);
  const command = takeApply(second.id);
  assert.notEqual(command.id, lost.id);
  assert.equal(command.payload.project.mounts[0].children.find(n => n.name === "Module0").source, "return 'new local version'");
  app.completeCommand(second.id, command.id, { ok: true, snapshot: lost.payload.project });
  const session = app.sessions.get(second.id);
  assert.equal(session.sync.state, "degraded");
  assert.equal(app.pendingStudioWrites.size, 0);
  assert.equal(fs.readFileSync(file, "utf8"), "return 'new local version'");
  await app.enqueueCommand(second.id, "apply_project_tree", {
    project: readLocalProjectState(project), reason: "manual_resync"
  });
  const retry = takeApply(second.id);
  app.completeCommand(second.id, retry.id, { ok: true, snapshot: retry.payload.project });
  assert.equal(session.connectionState, "ready");
  assert.notEqual(session.sync.state, "degraded");
});
