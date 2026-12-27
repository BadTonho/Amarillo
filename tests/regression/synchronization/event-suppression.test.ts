import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";

const { PluginRobloxApp } = require("../../../src/daemon/app");
const { writeStudioProjectStateAsync } = require("../../../src/daemon/project");
const { createTempDirectory } = require("../../helpers/test-temp");

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createMultiProjectWorkspace() {
  const workspace = createTempDirectory("amarillo-event-suppression-");
  const projAServer = path.join(workspace, "projectA", "ServerScriptService");
  const projBServer = path.join(workspace, "projectB", "ServerScriptService");
  fs.mkdirSync(projAServer, { recursive: true });
  fs.mkdirSync(projBServer, { recursive: true });

  fs.writeFileSync(
    path.join(workspace, "Alpha.project.json"),
    JSON.stringify({
      name: "Alpha",
      placeIds: [101],
      tree: {
        $className: "DataModel",
        ServerScriptService: {
          $path: "projectA/ServerScriptService"
        }
      }
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(workspace, "Beta.project.json"),
    JSON.stringify({
      name: "Beta",
      placeIds: [202],
      tree: {
        $className: "DataModel",
        ServerScriptService: {
          $path: "projectB/ServerScriptService"
        }
      }
    }),
    "utf8"
  );

  const alphaHello = path.join(projAServer, "Hello.server.luau");
  const betaHello = path.join(projBServer, "BetaHello.server.luau");
  fs.writeFileSync(alphaHello, "return 1", "utf8");
  fs.writeFileSync(betaHello, "return 10", "utf8");
  return { workspace, projAServer, projBServer, alphaHello, betaHello };
}

function serverSnapshot(scripts: Array<{ name: string; source: string }>) {
  return {
    mounts: [
      {
        id: "ServerScriptService",
        segments: ["ServerScriptService"],
        children: scripts.map((script) => ({
          name: script.name,
          className: "Script",
          fileKind: "server",
          ext: ".server.luau",
          source: script.source,
          properties: {},
          children: []
        }))
      }
    ]
  };
}

function createGate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test("disk write suppression ignores only the written path/content and allows independent files and human edits", async () => {
  const { workspace, projAServer, alphaHello } = createMultiProjectWorkspace();
  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();
  const { session } = app.openSession(101, null);

  app.updateStudioSnapshot(session.id, serverSnapshot([{ name: "Hello", source: "return 2" }]), "auto");
  await app.flushStudioWrite(session.id);

  // 1. Echo on Hello.server.luau with the exact content just written by Studio must be suppressed.
  app.onWorkspaceFileChanged(alphaHello);
  await wait(320);
  assert.equal(session.pendingCommands.length, 0);

  // 2. Creating an independent script Other.server.luau within the 1.5s window must NOT be suppressed.
  const otherPath = path.join(projAServer, "Other.server.luau");
  fs.writeFileSync(otherPath, "return 99", "utf8");
  app.onWorkspaceFileChanged(otherPath);
  await wait(320);

  assert.equal(session.pendingCommands.length, 1);
  assert.equal(session.pendingCommands[0].type, "apply_project_tree");
  const otherActivity = app.activityLog
    .query({ limit: 20 })
    .filter((entry) => entry.relativePath && entry.relativePath.replace(/\\/g, "/").endsWith("Other.server.luau"));
  assert.equal(otherActivity.length, 1);

  app.dequeueCommands(session.id);

  // 3. Human editing Hello.server.luau with different content within the 1.5s window must NOT be suppressed.
  fs.writeFileSync(alphaHello, "return 3 -- human edit", "utf8");
  app.onWorkspaceFileChanged(alphaHello);
  await wait(320);

  assert.equal(session.pendingCommands.length, 1);
  assert.equal(session.pendingCommands[0].type, "apply_file_patch");
  assert.equal(session.pendingCommands[0].payload.source, "return 3 -- human edit");
});

test("active Studio writes defer same-project events for post-write re-evaluation without blocking other projects", async () => {
  const { workspace, projAServer, alphaHello, betaHello } = createMultiProjectWorkspace();
  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();
  const { session: alphaSession } = app.openSession(101, null);
  const { session: betaSession } = app.openSession(202, null);

  // Seed beta snapshot so file patches work on beta
  app.cacheStudioSnapshot(betaSession, serverSnapshot([{ name: "BetaHello", source: "return 10" }]), "seed");

  const writeStarted = createGate();
  const allowWriteFinish = createGate();
  app.studioSnapshotWriter.writeProjectStateAsync = async (project, snapshot, options) => {
    const changes = await writeStudioProjectStateAsync(project, snapshot, options);
    writeStarted.release();
    await allowWriteFinish.promise;
    return changes;
  };

  app.updateStudioSnapshot(alphaSession.id, serverSnapshot([{ name: "Hello", source: "return 5" }]), "auto");
  const flushPromise = app.flushStudioWrite(alphaSession.id);
  await writeStarted.promise;

  // While Alpha's disk write is actively running:
  // a) An unrelated edit in Beta must proceed immediately without waiting for Alpha.
  fs.writeFileSync(betaHello, "return 11", "utf8");
  app.onWorkspaceFileChanged(betaHello);
  await wait(120);
  assert.equal(betaSession.pendingCommands.length, 1);
  assert.equal(betaSession.pendingCommands[0].type, "apply_file_patch");

  // b) In Alpha: both the daemon echo on Hello and a concurrent independent file Other arrive during the write.
  const otherPath = path.join(projAServer, "Other.server.luau");
  fs.writeFileSync(otherPath, "return 77", "utf8");
  app.onWorkspaceFileChanged(alphaHello);
  app.onWorkspaceFileChanged(otherPath);
  assert.equal(alphaSession.pendingCommands.length, 0);

  // Release Alpha's write: deferred events are re-evaluated; Hello echo is suppressed, Other is synced.
  allowWriteFinish.release();
  await flushPromise;
  await wait(320);

  assert.equal(alphaSession.pendingCommands.length, 1);
  assert.equal(alphaSession.pendingCommands[0].type, "apply_project_tree");
  const mount = alphaSession.pendingCommands[0].payload.project.mounts.find((m) => m.id === "ServerScriptService");
  assert.ok(mount.children.some((child) => child.name === "Other"));
});

test("deleting a script from Studio suppresses the delete echo but allows immediate local recreation", async () => {
  const { workspace, alphaHello } = createMultiProjectWorkspace();
  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();
  const { session } = app.openSession(101, null);

  // Studio deletes Hello
  app.updateStudioSnapshot(session.id, serverSnapshot([]), "auto");
  await app.flushStudioWrite(session.id);
  assert.equal(fs.existsSync(alphaHello), false);

  // Echo of deletion must be suppressed
  app.onWorkspaceFileChanged(alphaHello, "rename");
  await wait(320);
  assert.equal(session.pendingCommands.length, 0);

  // Recreating Hello locally within the 1.5s window must NOT be suppressed
  fs.writeFileSync(alphaHello, "return 123", "utf8");
  app.onWorkspaceFileChanged(alphaHello, "rename");
  await wait(320);
  assert.equal(session.pendingCommands.length, 1);
  assert.equal(session.pendingCommands[0].type, "apply_project_tree");
});
