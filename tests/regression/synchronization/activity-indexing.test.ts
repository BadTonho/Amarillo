import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";

const nodeFs = require("node:fs");
const { PluginRobloxApp } = require("../../../src/daemon/app");
const { createTempDirectory } = require("../../helpers/test-temp");

test("the activity cache keeps evicting the oldest text after replacements and refreshes", () => {
  const app = new PluginRobloxApp({ workspaceRoot: createTempDirectory("amarillo-activity-cache-") });
  const info = { hash: "hash", text: "x".repeat(1024 * 1024) };
  for (let pass = 0; pass < 2; pass++) {
    app.refreshActivityKnownFiles();
    for (let i = 0; i < 10; i++) app.setActivityFileState(String(i), info);
    app.setActivityFileState("2", info);
    app.setActivityFileState("10", info);
    assert.equal(app.activityFileStateTextBytes, 8 * 1024 * 1024);
    assert.equal(app.activityFileState.get("0").textTruncated, true);
    assert.equal(app.activityFileState.get("3").textTruncated, true);
    assert.equal(app.activityFileState.get("2").text, info.text);
  }
});

test("refreshActivityKnownFiles deduplicates shared mounts across base and derived projects", (t) => {
  const workspace = createTempDirectory("amarillo-activity-dedup-");
  const sharedDir = path.join(workspace, "sync", "ReplicatedStorage");
  fs.mkdirSync(sharedDir, { recursive: true });

  const sharedCount = 64;
  for (let i = 0; i < sharedCount; i++) {
    fs.writeFileSync(path.join(sharedDir, `Shared${i}.luau`), `return ${i}\n`, "utf8");
  }

  fs.writeFileSync(
    path.join(workspace, "Base.project.json"),
    JSON.stringify({
      name: "Base",
      abstract: true,
      tree: {
        $className: "DataModel",
        ReplicatedStorage: {
          $path: "sync/ReplicatedStorage"
        }
      }
    }),
    "utf8"
  );

  const derivedNames = ["Lobby", "Arena", "Dungeon"];
  for (let i = 0; i < derivedNames.length; i++) {
    const name = derivedNames[i];
    const exclusiveDir = path.join(workspace, "places", name, "ServerScriptService");
    fs.mkdirSync(exclusiveDir, { recursive: true });
    fs.writeFileSync(path.join(exclusiveDir, `${name}Main.server.luau`), `return "${name}"\n`, "utf8");
    fs.writeFileSync(
      path.join(workspace, `${name}.project.json`),
      JSON.stringify({
        name,
        extends: "Base.project.json",
        placeIds: [1000 + i],
        tree: {
          $className: "DataModel",
          ReplicatedStorage: {
            $path: "sync/ReplicatedStorage"
          },
          ServerScriptService: {
            $path: `places/${name}/ServerScriptService`
          }
        }
      }),
      "utf8"
    );
  }

  const app = new PluginRobloxApp({ workspaceRoot: workspace, host: "127.0.0.1", port: 8323 });
  app.refreshWorkspace();

  const readCounts = new Map<string, number>();
  const originalReadFileSync = nodeFs.readFileSync;
  t.mock.method(nodeFs, "readFileSync", (targetPath: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (typeof targetPath === "string" && targetPath.endsWith(".luau")) {
      const normalized = path.resolve(targetPath).replace(/\\/g, "/").toLowerCase();
      readCounts.set(normalized, (readCounts.get(normalized) || 0) + 1);
    }
    return originalReadFileSync.call(nodeFs, targetPath, ...rest);
  });

  app.refreshActivityKnownFiles();

  const expectedUniqueScripts = sharedCount + derivedNames.length;
  assert.equal(app.activityKnownFiles.size, expectedUniqueScripts);
  assert.equal(readCounts.size, expectedUniqueScripts);
  for (const [filePath, count] of readCounts.entries()) {
    assert.equal(count, 1, `Expected ${filePath} to be read once, got ${count}`);
  }
});
