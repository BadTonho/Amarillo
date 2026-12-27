import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";

const { PluginRobloxApp } = require("../../../src/daemon/app");
const { writeStudioProjectStateAsync } = require("../../../src/daemon/project");
const { createTempDirectory } = require("../../helpers/test-temp");

function createWorkspaceWithHello() {
  const workspace = createTempDirectory("amarillo-snapshot-writer-");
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

function createGate() {
  let resolveGate!: () => void;
  const promise = new Promise<void>((resolve) => {
    resolveGate = resolve;
  });
  return { promise, release: () => resolveGate() };
}

test("Studio snapshot arriving during an active disk write is preserved and verified with the persisted hash", async () => {
  const { workspace, scriptPath } = createWorkspaceWithHello();
  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();
  const { session } = app.openSession(0, null);

  const firstStarted = createGate();
  const allowFirstFinish = createGate();
  const secondStarted = createGate();
  const allowSecondFinish = createGate();
  const writesObserved: string[] = [];
  const verifiedHashes: string[] = [];

  const originalMarkVerified = app.markSyncVerified.bind(app);
  app.markSyncVerified = (targetSession, observedHash) => {
    verifiedHashes.push(observedHash);
    return originalMarkVerified(targetSession, observedHash);
  };

  app.studioSnapshotWriter.writeProjectStateAsync = async (project, snapshot, options) => {
    const source = snapshot.mounts[0].children[0].source;
    writesObserved.push(source);
    const changes = await writeStudioProjectStateAsync(project, snapshot, options);
    if (writesObserved.length === 1) {
      firstStarted.release();
      await allowFirstFinish.promise;
    } else if (writesObserved.length === 2) {
      secondStarted.release();
      await allowSecondFinish.promise;
    }
    return changes;
  };

  app.updateStudioSnapshot(session.id, helloSnapshot("return 2"), "manual");
  const hash2 = session.lastStudioHash;
  const flushPromise = app.flushStudioWrite(session.id);

  await firstStarted.promise;

  // Deliver revision 3 while revision 2 is still being written to disk.
  app.updateStudioSnapshot(session.id, helloSnapshot("return 3"), "auto");
  const hash3 = session.lastStudioHash;
  assert.notEqual(hash3, hash2);
  assert.equal(app.pendingStudioWrites.size, 1);
  assert.equal(app.sessionSummary(session).diskWritePending, true);

  // Release write 1; write 2 must begin immediately and manual verification must cite hash2 (not hash3).
  allowFirstFinish.release();
  await secondStarted.promise;
  assert.deepEqual(verifiedHashes, [hash2]);
  assert.equal(session.sync.lastPersistedHash, hash2);

  // Release write 2 and await full drain.
  allowSecondFinish.release();
  await flushPromise;

  assert.deepEqual(writesObserved, ["return 2", "return 3"]);
  assert.equal(fs.readFileSync(scriptPath, "utf8"), "return 3");
  assert.equal(app.pendingStudioWrites.size, 0);
  assert.equal(session.sync.lastPersistedHash, hash3);
  assert.equal(session.sync.lastObservedHash, hash3);
  assert.equal(session.sync.state, "ready");
  assert.equal(app.sessionSummary(session).diskWritePending, false);
});

test("Retrying the same snapshot after a disk write error schedules a fresh write", async () => {
  const { workspace, scriptPath } = createWorkspaceWithHello();
  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();
  const { session } = app.openSession(0, null);

  let attempts = 0;
  app.studioSnapshotWriter.writeProjectStateAsync = async (project, snapshot, options) => {
    attempts += 1;
    if (attempts === 1) {
      throw new Error("Simulated transient EBUSY");
    }
    return writeStudioProjectStateAsync(project, snapshot, options);
  };

  app.updateStudioSnapshot(session.id, helloSnapshot("return 2"), "auto");
  await app.flushStudioWrite(session.id);
  assert.equal(session.sync.state, "degraded");
  assert.equal(fs.readFileSync(scriptPath, "utf8"), "return 1");

  // Re-sending the exact same snapshot must retry writing instead of skipping as unchanged.
  app.updateStudioSnapshot(session.id, helloSnapshot("return 2"), "auto");
  assert.equal(app.pendingStudioWrites.size, 1);
  await app.flushStudioWrite(session.id);

  assert.equal(attempts, 2);
  assert.equal(fs.readFileSync(scriptPath, "utf8"), "return 2");
  assert.equal(session.sync.lastPersistedHash, session.lastStudioHash);
});
