import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";

const {
  comparePluginVersions,
  decidePluginInstallAction,
  installBundledPluginFile
} = require("../../../vscode-extension/plugin-install");
const { createTempDirectory } = require("../../helpers/test-temp");

function writePlugin(filePath: string, version: string, extra = "") {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `local PLUGIN_VERSION = "${version}"\n${extra}\n`, "utf8");
}

test("comparePluginVersions orders semver strings numerically and rejects invalid values", () => {
  assert.equal(comparePluginVersions("1.2.3", "1.2.3"), 0);
  assert.equal(comparePluginVersions("1.2.3", "1.2.10"), -1);
  assert.equal(comparePluginVersions("1.3.0", "1.2.9"), 1);
  assert.equal(comparePluginVersions("1.2.3", null), null);
  assert.equal(comparePluginVersions("invalid", "1.2.3"), null);
});

test("automatic plugin install respects autoInstallPlugin=false and blocks silent downgrades", async () => {
  const dir = createTempDirectory("amarillo-plugin-install-");
  const sourcePath = path.join(dir, "bundled", "Amarillo.lua");
  const targetPath = path.join(dir, "Roblox", "Plugins", "Amarillo.lua");

  writePlugin(sourcePath, "1.2.3", "-- bundled");
  writePlugin(targetPath, "1.1.0", "-- older");

  // 1. autoInstallEnabled = false skips automatic copy
  const disabledResult = await installBundledPluginFile({
    sourcePath,
    targetPath,
    autoInstallEnabled: false,
    explicit: false
  });
  assert.equal(disabledResult.status, "disabled");
  assert.match(fs.readFileSync(targetPath, "utf8"), /1\.1\.0/);

  // 2. autoInstallEnabled = true upgrades older installed plugin
  const upgradeResult = await installBundledPluginFile({
    sourcePath,
    targetPath,
    autoInstallEnabled: true,
    explicit: false
  });
  assert.equal(upgradeResult.status, "updated");
  assert.equal(upgradeResult.installedVersion, "1.2.3");
  assert.match(fs.readFileSync(targetPath, "utf8"), /-- bundled/);

  // 3. Newer installed plugin is never downgraded automatically
  writePlugin(targetPath, "1.3.0", "-- newer custom");
  const downgradeBlocked = await installBundledPluginFile({
    sourcePath,
    targetPath,
    autoInstallEnabled: true,
    explicit: false
  });
  assert.equal(downgradeBlocked.status, "skipped_newer");
  assert.equal(downgradeBlocked.installedVersion, "1.3.0");
  assert.match(fs.readFileSync(targetPath, "utf8"), /-- newer custom/);

  // 4. Explicit install asks for confirmation before downgrading
  let prompted = false;
  const declined = await installBundledPluginFile({
    sourcePath,
    targetPath,
    autoInstallEnabled: false,
    explicit: true,
    confirmDowngrade: async ({ sourceVersion, installedVersion }) => {
      prompted = true;
      assert.equal(sourceVersion, "1.2.3");
      assert.equal(installedVersion, "1.3.0");
      return false;
    }
  });
  assert.equal(prompted, true);
  assert.equal(declined.status, "skipped_newer");
  assert.match(fs.readFileSync(targetPath, "utf8"), /-- newer custom/);

  const accepted = await installBundledPluginFile({
    sourcePath,
    targetPath,
    autoInstallEnabled: false,
    explicit: true,
    confirmDowngrade: async () => true
  });
  assert.equal(accepted.status, "updated");
  assert.equal(accepted.installedVersion, "1.2.3");
  assert.match(fs.readFileSync(targetPath, "utf8"), /-- bundled/);
});

test("extension centralizes autoInstallPlugin decision inside silentPluginInstall", () => {
  const extensionSource = fs.readFileSync(
    path.join(__dirname, "..", "..", "..", "vscode-extension", "extension.js"),
    "utf8"
  );
  assert.match(extensionSource, /function isAutoInstallPluginEnabled\(\)/);
  assert.match(extensionSource, /async function silentPluginInstall\(context\)\s*\{\s*if \(!isAutoInstallPluginEnabled\(\)\)/);
  assert.equal(
    decidePluginInstallAction({
      autoInstallEnabled: false,
      explicit: false,
      targetExists: false,
      filesEqual: false,
      sourceVersion: "1.2.3",
      installedVersion: null
    }).status,
    "disabled"
  );
});
