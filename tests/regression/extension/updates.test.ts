import { test, type TestContext } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { zipSync } from "fflate";

const { registerUpdates, selectUpdate, verifyPackage } = require("../../../vscode-extension/updates");
const manifest = require("../../../vscode-extension/package.json");

function fixture(version = "1.2.4", publisher = "TonhoStudios") {
  const bytes = Buffer.from(zipSync({
    "extension/package.json": Buffer.from(JSON.stringify({ name: "amarillo-vscode", publisher, version }))
  }));
  const release = {
    tag_name: `v${version}`, draft: false, prerelease: false, body: "Release notes",
    assets: [{ name: `amarillo-vscode-${version}.vsix`, state: "uploaded", size: bytes.length,
      digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}` }]
  };
  return { bytes, release };
}

function setup(t: TestContext, options = {}, answers: string[] = []) {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), "amarillo-updates-"));
  const state = new Map();
  const requests: string[] = [], messages: string[] = [], errors: string[] = [], commands: string[] = [];
  let manual: () => Promise<void>;
  let clock = Date.UTC(2026, 11, 27);
  t.mock.method(Date, "now", () => clock);
  const { bytes, release } = fixture();
  const server = {
    bytes, release, redirect: "https://release-assets.githubusercontent.com/mock",
    async fetch(url) {
      requests.push(String(url));
      if (String(url).startsWith("https://api.github.com/repos/BadTonho/Amarillo/releases?")) {
        return Response.json([server.release]);
      }
      if (String(url).startsWith("https://github.com/BadTonho/Amarillo/releases/download/")) {
        return Response.redirect(server.redirect, 302);
      }
      return new Response(new Uint8Array(server.bytes));
    }
  };
  const docs = [];
  let content;
  const api = {
    commands: {
      registerCommand(name, fn) {
        assert.equal(name, "amarillo.checkForUpdates");
        manual = fn;
        return { dispose() {} };
      },
      async executeCommand(name, file) {
        commands.push(name);
        if (name === "workbench.extensions.installExtension") assert.deepEqual(fs.readFileSync(file), bytes);
      }
    },
    Uri: { file: file => file, parse: uri => ({ path: new URL(uri).pathname }) },
    window: {
      showInformationMessage(message) { messages.push(message); return answers.shift(); },
      showErrorMessage(message) { errors.push(message); },
      showTextDocument(doc) { docs.push(doc); }
    },
    workspace: {
      getConfiguration: () => ({ get: (name, fallback) => options[name] ?? fallback }),
      registerTextDocumentContentProvider(scheme, provider) {
        assert.equal(scheme, "amarillo-release");
        content = provider;
        return { dispose() {} };
      },
      openTextDocument: uri => ({ uri, content: content.provideTextDocumentContent(uri) })
    }
  };
  const context = {
    extension: { packageJSON: { version: "1.2.3" } },
    globalStorageUri: { fsPath: storage },
    globalState: { get: (k, fallback) => state.get(k) ?? fallback, update: (k, v) => state.set(k, v) }
  };
  const service = registerUpdates(api, context, () => {}, () => 3, server.fetch);
  t.after(() => {
    service.dispose();
    fs.rmSync(storage, { recursive: true, force: true });
  });
  return { requests, messages, errors, commands, docs, storage, server, manual, tick: service.checkInBackground,
    advance: hours => { clock += hours * 3600000; } };
}

test("update settings are application-only and never install by default", () => {
  const settings = manifest.contributes.configuration.properties;
  for (const [key, value] of Object.entries({ enabled: true, intervalHours: 6, autoDownload: true,
    autoInstall: false, notify: true, includePrereleases: false })) {
    assert.equal(settings[`amarillo.updates.${key}`].scope, "application");
    assert.equal(settings[`amarillo.updates.${key}`].default, value);
  }
});

test("selects newer numeric versions, ignores drafts and requires opt-in for beta", () => {
  const list = [fixture("1.2.9").release, fixture("1.2.10").release,
    { ...fixture("1.3.0").release, prerelease: true }, { ...fixture("2.0.0").release, draft: true }];
  assert.equal(selectUpdate(list, "1.2.3", false).version, "1.2.10");
  assert.equal(selectUpdate(list, "1.2.10", false), undefined);
  assert.equal(selectUpdate(list, "1.2.10", true).version, "1.3.0");
  assert.equal(selectUpdate(list, "3.0.0", true), undefined);
  const { release, bytes } = fixture("1.2.4", "Other");
  assert.throws(() => verifyPackage(bytes, selectUpdate([release], "1.2.3", false)), /identity/);
  release.assets[0].digest = "";
  assert.throws(() => selectUpdate([release], "1.2.3", false), /metadata/);
});

test("checks every six hours, reuses the verified download and only reloads by consent", async t => {
  const h = setup(t, {}, ["Later", "What's new", "Update now", "Later", "Reload Window"]);
  await Promise.all([h.tick(), h.tick()]);
  assert.equal(h.requests.length, 3);
  assert.equal(h.commands.length, 0);
  h.advance(5);
  await h.tick();
  assert.equal(h.requests.length, 3);
  h.advance(1);
  await h.tick();
  assert.equal(h.requests.length, 4);
  assert.equal(h.docs[0].uri.path, "/Amarillo-v1.2.4.txt");
  assert.match(h.docs[0].content, /Release notes/);
  assert.deepEqual(h.commands, ["workbench.extensions.installExtension"]);
  assert.equal(fs.readdirSync(h.storage).some(file => file.startsWith("install-")), false);
  await h.manual();
  assert.deepEqual(h.commands, ["workbench.extensions.installExtension", "workbench.action.reloadWindow"]);
  assert.deepEqual(h.errors, []);
});

test("manual checks work without background access and Later avoids optional downloads", async t => {
  const h = setup(t, { enabled: false, autoDownload: false }, ["Later"]);
  await h.tick();
  assert.equal(h.requests.length, 0);
  await h.manual();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.commands, []);
});

test("optional silent installation never reloads the editor on its own", async t => {
  const h = setup(t, { notify: false, autoInstall: true });
  await h.tick();
  assert.deepEqual(h.commands, ["workbench.extensions.installExtension"]);
  assert.deepEqual(h.messages, []);
});

test("unexpected redirects and tampered downloads never reach the installer", async t => {
  const h = setup(t, {}, ["Update now"]);
  h.server.redirect = "https://example.org/file";
  await h.manual();
  assert.match(h.errors[0], /redirect/);
  h.server.redirect = "https://release-assets.githubusercontent.com/mock";
  h.server.bytes[0] ^= 1;
  await h.manual();
  assert.match(h.errors[1], /SHA-256/);
  assert.deepEqual(h.commands, []);
  assert.deepEqual(fs.readdirSync(h.storage), []);
});
