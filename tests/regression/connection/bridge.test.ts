import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as net from "node:net";
import * as fs from "node:fs";
import * as path from "node:path";
import { once } from "node:events";
const { BridgeStateMachine } = require("../../../vscode-extension/bridge-state");
const { PluginRobloxApp } = require("../../../src/daemon/app");
const { createWorkspaceWithProject } = require("../../helpers/daemon-workspace");

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as net.AddressInfo;
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

test("the bridge listens before history reads file contents and reuses project discovery", async t => {
  const workspaceRoot = createWorkspaceWithProject();
  const mount = path.join(workspaceRoot, "sync", "ServerScriptService");
  const script = path.join(mount, "Hello.server.luau");
  const removed = path.join(mount, "Removed.luau");
  fs.writeFileSync(removed, "return 2");
  const untouched = path.join(mount, "Other.luau");
  fs.writeFileSync(untouched, "return 3");
  const app = new PluginRobloxApp({ workspaceRoot, host: "127.0.0.1", port: await freePort(), autoSyncToStudio: false });
  t.after(() => app.stop());
  const nodeFs = require("node:fs");
  const readDir = nodeFs.readdirSync;
  let scans = 0;
  t.mock.method(nodeFs, "readdirSync", (dir, ...args) => {
    if (path.resolve(dir) === mount) scans++;
    return readDir(dir, ...args);
  });
  await app.start();
  assert.ok(app.httpServer.listening);
  assert.equal(app.activityFileState.size, 0, "content hashing blocked listen");
  assert.equal(scans, 1);
  assert.equal(app.activityKnownFiles.size, 3);

  fs.writeFileSync(script, "return 42");
  app.onWorkspaceFileChanged(script);
  fs.unlinkSync(removed);
  app.onWorkspaceFileChanged(removed);
  const url = `http://127.0.0.1:${app.port}`;
  const health = await (await fetch(url + "/health")).json() as any;
  assert.equal(health.projectCount, 1);
  const result = await (await fetch(url + "/connection/request", { method: "POST", body: "{}" })).json() as any;
  assert.equal(result.offer.status, "pending");
  const key = (file: string) => file.replace(/\\/g, "/");
  assert.equal(app.activityFileState.get(key(script)).text, "return 42");
  assert.equal(app.activityFileState.get(key(untouched)).text, "return 3");
  assert.equal(app.activityKnownFiles.has(key(removed)), false);
  assert.deepEqual(app.activityLog.query({ limit: 5 }).map(entry => entry.action).sort(), ["delete", "modify"]);
});

test("shutdown cancels outstanding history reads", async t => {
  const workspaceRoot = createWorkspaceWithProject();
  const app = new PluginRobloxApp({ workspaceRoot, port: await freePort() });
  t.after(() => app.stop());
  await app.start();
  await app.stop();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(app.activityFileState.size, 0);
});

test("a minute of connection refusals still leads to exactly one successful start", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const state = new BridgeStateMachine();
  const start = Date.now();
  let starts = 0;
  const launch = async () => {
    starts++;
    state.attachProcess({ killed: false });
    await state.waitForHealth(async () => {
      if (Date.now() - start < 60000) throw new Error("ECONNREFUSED");
      return { ok: true };
    });
  };
  const pending = Array.from({ length: 10 }, () => state.startOnce(launch));
  for (let i = 0; i < 120; i++) {
    await new Promise<void>(resolve => setImmediate(resolve));
    t.mock.timers.tick(500);
  }
  await Promise.all(pending);
  assert.equal(starts, 1);
  assert.equal(state.startInProgress, false);
});

test("strict startup leaves the other workspace listener on its own port", async t => {
  const owner = net.createServer(socket => socket.end("original"));
  owner.listen(0, "127.0.0.1");
  await once(owner, "listening");
  t.after(() => { owner.close(); });
  const { port } = owner.address() as net.AddressInfo;
  const app = new PluginRobloxApp({
    workspaceRoot: createWorkspaceWithProject(), host: "127.0.0.1", port, strictPort: true
  });
  await assert.rejects(app.start(), { code: "EADDRINUSE" });
  const client = net.connect(port, "127.0.0.1");
  t.after(() => { client.destroy(); });
  const [data] = await once(client, "data");
  assert.equal(data.toString(), "original");
  assert.equal(app.port, port);
});
