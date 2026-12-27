import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { createProject } from "../fixtures/project";
const { PluginRobloxApp } = require("../../src/daemon/app");
const { invoke } = require("../helpers/daemon-workspace");
const runtime = require("../../src/daemon/version");
const manifest = require("../../amarillo-version.json");

test("extension, plugin and daemon agree on the published protocol and versions", () => {
  assert.equal(runtime.AMARILLO_PROTOCOL_VERSION, manifest.protocolVersion);
  assert.equal(runtime.CURRENT_PLUGIN_VERSION, manifest.pluginVersion);
  assert.equal(runtime.DAEMON_VERSION, manifest.daemonVersion);
  assert.equal(require("../../vscode-extension/package.json").version, manifest.extensionVersion);
  for (const name of ["src/plugin/Amarillo.lua", "vscode-extension-src/extension.ts"]) {
    const source = fs.readFileSync(path.resolve(__dirname, "../..", name), "utf8");
    assert.equal(Number(source.match(/AMARILLO_PROTOCOL_VERSION\s*=\s*(\d+)/)?.[1]), manifest.protocolVersion);
  }
});

for (const protocol of [2, 999]) {
  test(`legacy 1.2.2 client with protocol ${protocol} and flat configuration`, async () => {
    const { root } = createProject(2);
    const file = path.join(root, ".pluginroblox.json");
    const config = JSON.stringify({ daemonPort: 8323, autoSyncToStudio: false });
    fs.writeFileSync(file, config);
    const app = new PluginRobloxApp({ workspaceRoot: root });
    app.refreshWorkspace();
    assert.equal(app.autoSyncToStudio, false);
    const response = await invoke(app, "POST", "/connection/accept", {
      studioInstanceId: "previous-version", pluginVersion: "1.2.2", pluginProtocolVersion: protocol,
      placeId: 0, truthSource: "pc"
    });
    assert.equal(response.statusCode, 200);
    const session = response.payload.session;
    assert.equal(session.versionState === "blocked", protocol !== 2);
    const commands = app.dequeueCommands(session.id).commands;
    assert.equal(commands.some(cmd => cmd.type === "apply_project_tree"), protocol === 2);
    assert.equal(fs.readFileSync(file, "utf8"), config);
  });
}
