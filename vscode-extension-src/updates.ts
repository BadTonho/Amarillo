import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { unzipSync } from "fflate";

const repo = "BadTonho/Amarillo";
const listUrl = `https://api.github.com/repos/${repo}/releases?per_page=30`;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const maxPackage = 32 * 1024 * 1024;
const compare = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

interface Update {
  version: string;
  prerelease: boolean;
  notes: string;
  url: string;
  digest: string;
  size: number;
}

export function selectUpdate(releases, current: string, includePrereleases: boolean): Update | undefined {
  if (!Array.isArray(releases) || !versionPattern.test(current)) throw new Error("Invalid release or local version.");
  const release = releases.filter(item => item?.draft === false &&
    (item.prerelease === false || (includePrereleases && item.prerelease === true)) &&
    typeof item.tag_name === "string" && item.tag_name.startsWith("v") &&
    versionPattern.test(item.tag_name.slice(1)) && compare(item.tag_name.slice(1), current) > 0
  ).sort((a, b) => compare(b.tag_name, a.tag_name))[0];
  if (!release) return;
  const version = release.tag_name.slice(1);
  const name = `amarillo-vscode-${version}.vsix`;
  const asset = release.assets?.find(entry => entry.name === name && entry.state === "uploaded");
  if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
      !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maxPackage) {
    throw new Error(`Missing or invalid GitHub VSIX metadata for v${version}.`);
  }
  // Never follow a URL taken from release notes or an asset supplied by another repository.
  return {
    version, prerelease: release.prerelease, notes: String(release.body || ""),
    url: `https://github.com/${repo}/releases/download/v${version}/${name}`,
    digest: asset.digest, size: asset.size
  };
}

export function verifyPackage(bytes: Buffer, update: Update) {
  if (bytes.length !== update.size || `sha256:${createHash("sha256").update(bytes).digest("hex")}` !== update.digest) {
    throw new Error("VSIX size or SHA-256 mismatch.");
  }
  const name = "extension/package.json";
  let found = false;
  const entries = unzipSync(bytes, { filter(entry) {
    if (entry.name !== name) return false;
    if (found || entry.originalSize > 512 * 1024) throw new Error("Invalid VSIX manifest.");
    found = true;
    return true;
  } });
  if (!entries[name]) throw new Error("Missing VSIX manifest.");
  const manifest = JSON.parse(Buffer.from(entries[name]).toString("utf8"));
  if (manifest.publisher !== "TonhoStudios" || manifest.name !== "amarillo-vscode" ||
      manifest.version !== update.version) throw new Error("Unexpected VSIX identity or version.");
}

async function download(url: string, limit: number, signal: AbortSignal, request: typeof fetch) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort", cancel);
  const timer = setTimeout(cancel, 45000);
  try {
    const options = { signal: controller.signal, redirect: "manual" as const,
      headers: { "User-Agent": "Amarillo-VSCode", Accept: url === listUrl ? "application/vnd.github+json" : "application/octet-stream" } };
    let response = await request(url, options);
    if (url !== listUrl && [301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const target = new URL(response.headers.get("location") || "");
      if (target.origin !== "https://release-assets.githubusercontent.com" &&
          target.origin !== "https://objects.githubusercontent.com") throw new Error("Unexpected VSIX redirect.");
      response = await request(target, options);
    }
    if (!response.ok || !response.body) throw new Error(`GitHub returned HTTP ${response.status}.`);
    const chunks: Buffer[] = [];
    let size = 0;
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error("GitHub download exceeds its allowed size.");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
    controller.abort();
    signal.removeEventListener("abort", cancel);
  }
}

export function registerUpdates(vscode, context, log, notificationLevel, request: typeof fetch = fetch) {
  const current = context.extension.packageJSON.version;
  const config = () => vscode.workspace.getConfiguration("amarillo.updates");
  const storage = context.globalStorageUri.fsPath;
  const cache = path.join(storage, "pending.vsix");
  const stop = new AbortController();
  const notes = new Map<string, string>();
  const provider = vscode.workspace.registerTextDocumentContentProvider("amarillo-release", {
    provideTextDocumentContent: uri => notes.get(uri.path) ?? ""
  });
  let inFlight: Promise<void> | undefined;
  let installed: string | undefined;

  async function getPackage(update: Update) {
    try {
      const bytes = await fs.readFile(cache);
      verifyPackage(bytes, update);
      return bytes;
    } catch {
      // A stale, damaged or absent cache always requires a fresh verified download.
    }
    const bytes = await download(update.url, update.size, stop.signal, request);
    verifyPackage(bytes, update);
    await fs.mkdir(storage, { recursive: true });
    await fs.writeFile(cache, bytes, { mode: 0o600 });
    return bytes;
  }

  async function reloadPrompt() {
    const answer = await vscode.window.showInformationMessage(
      `Amarillo v${installed} installed. Reload VS Code to activate it. Restart Roblox Studio if it was open.`,
      "Reload Window", "Later");
    if (answer === "Reload Window" && !stop.signal.aborted) {
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
    }
  }

  async function check(manual: boolean) {
    if (installed) {
      if (manual) await reloadPrompt();
      return;
    }
    const settings = config();
    const beta = settings.get("includePrereleases", false);
    const key = `amarillo.lastUpdateCheck.${current}.${beta}`;
    if (!manual) {
      if (!settings.get("enabled", true)) return;
      const elapsed = Date.now() - context.globalState.get(key, 0);
      if (elapsed >= 0 && elapsed < settings.get("intervalHours", 6) * 3600000) return;
    }
    await context.globalState.update(key, Date.now());
    const json = await download(listUrl, 4 * 1024 * 1024, stop.signal, request);
    const update = selectUpdate(JSON.parse(json.toString("utf8")), current, beta);
    if (!update) {
      if (manual) await vscode.window.showInformationMessage(`Amarillo v${current} is up to date.`);
      return;
    }
    const allowed = () => !stop.signal.aborted && (manual || config().get("enabled", true)) &&
      (!update.prerelease || config().get("includePrereleases", false));
    if (!allowed()) return;
    const notify = () => manual || (config().get("notify", true) && notificationLevel() >= 3);
    log(`Amarillo v${update.version} available on GitHub.`);
    let bytes = settings.get("autoDownload", true) ? await getPackage(update) : undefined;
    if (!allowed()) return;
    const automatic = !manual && bytes && config().get("autoDownload", true) && config().get("autoInstall", false);
    if (!automatic) {
      if (!notify()) return;
      const message = `Amarillo v${current} → v${update.version}${update.prerelease ? " (pre-release)" : ""}. ${bytes ? "Download verified." : "Update available."}`;
      let choice = await vscode.window.showInformationMessage(message, "Update now", "What's new", "Later");
      if (choice === "What's new" && allowed()) {
        // Read-only text avoids creating an unsaved editor or loading remote Markdown content.
        const uri = vscode.Uri.parse(`amarillo-release:/Amarillo-v${update.version}.txt`);
        notes.set(uri.path, `Amarillo v${update.version}\n\n${update.notes || "No release notes."}`);
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, { preview: true });
        choice = await vscode.window.showInformationMessage(message, "Update now", "Later");
      }
      if (choice !== "Update now" || !allowed()) return;
    }
    bytes ??= await getPackage(update);
    // Keep the exact verified bytes separate from the cache shared by VS Code windows.
    const folder = await fs.mkdtemp(path.join(storage, "install-"));
    try {
      const file = path.join(folder, "amarillo.vsix");
      await fs.writeFile(file, bytes, { flag: "wx", mode: 0o600 });
      if (!allowed() || (automatic && (!config().get("autoInstall", false) || !config().get("autoDownload", true)))) return;
      await vscode.commands.executeCommand("workbench.extensions.installExtension", vscode.Uri.file(file));
      installed = update.version;
      log(`Amarillo v${installed} installation completed.`);
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
    if (notify() && !stop.signal.aborted) await reloadPrompt();
  }

  function run(manual = false) {
    if (inFlight) return inFlight;
    inFlight = check(manual).catch(error => {
      if (stop.signal.aborted) return;
      const message = `Amarillo update failed: ${error.message}`;
      log(message);
      if (manual || (config().get("notify", true) && notificationLevel() >= 1 && config().get("autoInstall", false))) {
        void vscode.window.showErrorMessage(message);
      }
    }).finally(() => { inFlight = undefined; });
    return inFlight;
  }

  const command = vscode.commands.registerCommand("amarillo.checkForUpdates", () => run(true));
  const initial = setTimeout(() => void run(), 5000);
  const timer = setInterval(() => void run(), 60000);
  return {
    checkInBackground: () => run(),
    dispose() {
      stop.abort();
      clearTimeout(initial);
      clearInterval(timer);
      command.dispose();
      provider.dispose();
      notes.clear();
    }
  };
}
