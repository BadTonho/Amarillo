import * as fs from "node:fs/promises";
import * as syncFs from "node:fs";
import * as path from "node:path";

const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function comparePluginVersions(left: string | null | undefined, right: string | null | undefined): number | null {
  if (!left || !right) {
    return null;
  }
  const a = String(left).trim();
  const b = String(right).trim();
  if (!SEMVER_PATTERN.test(a) || !SEMVER_PATTERN.test(b)) {
    return null;
  }
  const aParts = a.split(".").map(Number);
  const bParts = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (aParts[i] !== bParts[i]) {
      return aParts[i] < bParts[i] ? -1 : 1;
    }
  }
  return 0;
}

export async function readPluginVersionFromFile(filePath: string): Promise<string | null> {
  try {
    const source = await fs.readFile(filePath, "utf8");
    const match = source.match(/local\s+PLUGIN_VERSION\s*=\s*["']([^"']+)["']/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function filesMatch(leftPath: string, rightPath: string): Promise<boolean> {
  try {
    const [left, right] = await Promise.all([fs.readFile(leftPath), fs.readFile(rightPath)]);
    return left.equals(right);
  } catch {
    return false;
  }
}

export interface PluginInstallDecisionInput {
  autoInstallEnabled: boolean;
  explicit: boolean;
  allowDowngrade?: boolean;
  targetExists: boolean;
  filesEqual: boolean;
  sourceVersion: string | null;
  installedVersion: string | null;
}

export type PluginInstallDecision =
  | { action: "skip"; status: "disabled" | "up_to_date" }
  | { action: "confirm_downgrade"; status: "skipped_newer"; sourceVersion: string; installedVersion: string }
  | { action: "copy"; status: "installed" | "updated" };

export function decidePluginInstallAction(input: PluginInstallDecisionInput): PluginInstallDecision {
  if (!input.explicit && !input.autoInstallEnabled) {
    return { action: "skip", status: "disabled" };
  }
  if (!input.explicit && input.targetExists && input.filesEqual) {
    return { action: "skip", status: "up_to_date" };
  }
  if (input.targetExists && input.sourceVersion && input.installedVersion) {
    const comparison = comparePluginVersions(input.sourceVersion, input.installedVersion);
    if (comparison !== null && comparison < 0 && !input.allowDowngrade) {
      return {
        action: "confirm_downgrade",
        status: "skipped_newer",
        sourceVersion: input.sourceVersion,
        installedVersion: input.installedVersion
      };
    }
  }
  return {
    action: "copy",
    status: input.targetExists ? "updated" : "installed"
  };
}

export interface InstallBundledPluginOptions {
  sourcePath: string;
  targetPath: string;
  autoInstallEnabled: boolean;
  explicit: boolean;
  allowDowngrade?: boolean;
  confirmDowngrade?: (info: { sourceVersion: string; installedVersion: string; targetPath: string }) => Promise<boolean>;
}

export async function installBundledPluginFile(options: InstallBundledPluginOptions) {
  const { sourcePath, targetPath } = options;
  const targetExists = syncFs.existsSync(targetPath);
  const [sourceVersion, installedVersion, filesEqual] = await Promise.all([
    readPluginVersionFromFile(sourcePath),
    targetExists ? readPluginVersionFromFile(targetPath) : Promise.resolve(null),
    targetExists ? filesMatch(sourcePath, targetPath) : Promise.resolve(false)
  ]);

  const decision = decidePluginInstallAction({
    autoInstallEnabled: options.autoInstallEnabled,
    explicit: options.explicit,
    allowDowngrade: options.allowDowngrade,
    targetExists,
    filesEqual,
    sourceVersion,
    installedVersion
  });

  if (decision.action === "skip") {
    return {
      ok: true,
      status: decision.status,
      sourcePath,
      targetPath,
      sourceVersion,
      installedVersion
    };
  }

  if (decision.action === "confirm_downgrade") {
    const confirmed = options.confirmDowngrade
      ? await options.confirmDowngrade({
        sourceVersion: decision.sourceVersion,
        installedVersion: decision.installedVersion,
        targetPath
      })
      : false;
    if (!confirmed) {
      return {
        ok: true,
        status: "skipped_newer",
        sourcePath,
        targetPath,
        sourceVersion,
        installedVersion
      };
    }
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.copyFile(sourcePath, targetPath);
  if (!(await filesMatch(sourcePath, targetPath))) {
    throw new Error(`Plugin copy verification failed at: ${targetPath}`);
  }
  const finalVersion = await readPluginVersionFromFile(targetPath);
  if (sourceVersion && finalVersion !== sourceVersion) {
    throw new Error(`Plugin version verification failed: expected ${sourceVersion}, installed ${finalVersion || "unknown"}.`);
  }
  return {
    ok: true,
    status: targetExists ? "updated" : "installed",
    sourcePath,
    targetPath,
    sourceVersion,
    installedVersion: finalVersion
  };
}
