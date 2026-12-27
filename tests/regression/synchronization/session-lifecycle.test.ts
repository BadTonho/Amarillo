import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";

const { PluginRobloxApp } = require("../../../src/daemon/app");
const { createTempDirectory } = require("../../helpers/test-temp");

function createWorkspaceWithHello() {
  const workspace = createTempDirectory("amarillo-session-lifecycle-");
  const serverDir = path.join(workspace, "sync", "ServerScriptService");
  fs.mkdirSync(serverDir, { recursive: true });
  fs.writeFileSync(
    path.join(workspace, "Demo.project.json"),
    JSON.stringify({
      name: "Demo",
      tree: {
        $className: "DataModel",
        ServerScriptService: {
          $path: "sync/ServerScriptService"
        }
      }
    }),
    "utf8"
  );
  const scriptPath = path.join(serverDir, "Hello.server.luau");
  fs.writeFileSync(scriptPath, "return 1", "utf8");
  return { workspace, scriptPath };
}

function helloSnapshot(source: string) {
  return {
    mounts: [
      {
        id: "ServerScriptService",
        segments: ["ServerScriptService"],
        children: [
          {
            name: "Hello",
            className: "Script",
            fileKind: "server",
            ext: ".server.luau",
            source,
            properties: {},
            children: []
          }
        ]
      }
    ]
  };
}

async function invoke(app, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const request = Readable.from(payload ? [Buffer.from(payload, "utf8")] : []) as Readable & {
    method: string;
    url: string;
    headers: Record<string, string>;
    socket: { remoteAddress: string };
  };
  request.method = method;
  request.url = url;
  request.headers = {
    host: "127.0.0.1:8323",
    "content-type": "application/json",
    ...headers
  };
  request.socket = { remoteAddress: "127.0.0.1" };

  let statusCode = 200;
  let responseBody = "";
  const response = {
    writeHead(code: number) {
      statusCode = code;
    },
    end(chunk = "") {
      responseBody += String(chunk);
    }
  };

  await app.handleHttp(request, response);
  return {
    statusCode,
    payload: responseBody ? JSON.parse(responseBody) : null
  };
}

test("closing a session via HTTP flushes pending Studio snapshot writes before removing the session", async () => {
  const { workspace, scriptPath } = createWorkspaceWithHello();
  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();
  const { session } = app.openSession(0, null);
  const authHeaders = { "x-amarillo-session-token": session.sessionToken };

  const snapResponse = await invoke(app, "POST", "/studio/snapshot", {
    sessionId: session.id,
    reason: "auto",
    snapshot: helloSnapshot("return 42")
  }, authHeaders);
  assert.equal(snapResponse.statusCode, 200);
  assert.equal(snapResponse.payload.ok, true);
  assert.equal(snapResponse.payload.received, true);
  assert.equal(snapResponse.payload.persisted, false);
  assert.equal(snapResponse.payload.diskWritePending, true);
  assert.equal(app.sessionSummary(session).diskWritePending, true);
  assert.match(app.sessionSummary(session).syncMessage, /persisting/i);

  const closeResponse = await invoke(app, "POST", "/session/close", {
    sessionId: session.id
  }, authHeaders);
  assert.equal(closeResponse.statusCode, 200);
  assert.equal(closeResponse.payload.ok, true);
  assert.equal(closeResponse.payload.closed, true);
  assert.equal(closeResponse.payload.flushed, true);
  assert.equal(app.sessions.has(session.id), false);
  assert.equal(app.pendingStudioWrites.size, 0);
  assert.equal(fs.readFileSync(scriptPath, "utf8"), "return 42");
});

test("closing a session via HTTP reports disk write failures and flush timeouts explicitly", async () => {
  const { workspace, scriptPath } = createWorkspaceWithHello();
  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();

  // Case 1: disk write throws during flush on close
  const { session: failingSession } = app.openSession(0, null);
  app.studioSnapshotWriter.writeProjectStateAsync = async () => {
    throw new Error("Simulated disk full");
  };
  app.updateStudioSnapshot(failingSession.id, helloSnapshot("return 99"), "auto");

  const failClose = await invoke(app, "POST", "/session/close", {
    sessionId: failingSession.id
  }, { "x-amarillo-session-token": failingSession.sessionToken });
  assert.equal(failClose.statusCode, 500);
  assert.equal(failClose.payload.ok, false);
  assert.equal(failClose.payload.closed, true);
  assert.equal(failClose.payload.code, "DISK_WRITE_FAILED");
  assert.match(failClose.payload.error, /Simulated disk full/);
  assert.equal(app.sessions.has(failingSession.id), false);
  assert.equal(fs.readFileSync(scriptPath, "utf8"), "return 1");
  assert.ok(app.errorTracker.query({ limit: 10 }).some((entry) => entry.code === "SESSION-CLOSE-FLUSH-ERROR"));

  // Case 2: disk write hangs past flushTimeoutMs on close
  let releaseHungWrite!: () => void;
  const hungWrite = new Promise<void>((resolve) => {
    releaseHungWrite = resolve;
  });
  const { session: timeoutSession } = app.openSession(0, null);
  app.studioSnapshotWriter.writeProjectStateAsync = async () => {
    await hungWrite;
    return [];
  };
  app.updateStudioSnapshot(timeoutSession.id, helloSnapshot("return 100"), "auto");

  const timeoutClose = await invoke(app, "POST", "/session/close", {
    sessionId: timeoutSession.id,
    flushTimeoutMs: 30
  }, { "x-amarillo-session-token": timeoutSession.sessionToken });
  assert.equal(timeoutClose.statusCode, 504);
  assert.equal(timeoutClose.payload.ok, false);
  assert.equal(timeoutClose.payload.closed, true);
  assert.equal(timeoutClose.payload.timedOut, true);
  assert.equal(timeoutClose.payload.code, "DISK_FLUSH_TIMEOUT");
  assert.equal(app.sessions.has(timeoutSession.id), false);
  assert.ok(app.errorTracker.query({ limit: 10 }).some((entry) => entry.code === "SESSION-CLOSE-FLUSH-TIMEOUT"));

  releaseHungWrite();
  await app.drainPendingStudioWrites(500);
});

test("pending command promises reject immediately on session close, window reclaim, and reconnect", async () => {
  const { workspace } = createWorkspaceWithHello();
  const app = new PluginRobloxApp({
    workspaceRoot: workspace,
    host: "127.0.0.1",
    port: 8323,
    initialStudioContactGraceMs: 5,
    studioSessionStaleMs: 15
  });
  app.refreshWorkspace();

  // 1. Session close
  const { session: s1 } = app.openSession(0, null, { studioInstanceId: "studio-a" });
  const pendingOnClose = app.enqueueCommand(s1.id, "get_tree", {}, true, 5000);
  await app.closeSession(s1.id);
  await assert.rejects(pendingOnClose, /Studio session closed/i);

  // 2. Window switch / reclaim
  const { session: s2 } = app.openSession(0, null, { studioInstanceId: "studio-a" });
  s2.lastStudioContactAt = new Date(Date.now() - 1000).toISOString();
  const pendingOnReclaim = app.enqueueCommand(s2.id, "get_tree", {}, true, 5000);
  app.openSession(0, null, { studioInstanceId: "studio-b" });
  await assert.rejects(pendingOnReclaim, /reclaimed/i);

  // 3. Reconnect while non-ready
  s2.connectionState = "error";
  const pendingOnReconnect = app.enqueueCommand(s2.id, "get_tree", {}, true, 5000);
  app.openSession(0, null, { studioInstanceId: "studio-b", connectionState: "ready" });
  await assert.rejects(pendingOnReconnect, /reconnected/i);
});
