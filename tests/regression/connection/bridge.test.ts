import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as net from "node:net";
import { once } from "node:events";
const { BridgeStateMachine } = require("../../../vscode-extension/bridge-state");
const { PluginRobloxApp } = require("../../../src/daemon/app");
const { createWorkspaceWithProject } = require("../../helpers/daemon-workspace");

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
