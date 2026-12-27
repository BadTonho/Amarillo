import * as fs from "node:fs";
import * as path from "node:path";

const compare = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

function notesPath(root: string, folder: string) {
  return path.join(root, "changelogs", folder, "CHANGELOG.md");
}

export function archiveChanges(root: string, current: string, next: string) {
  if (current === next) return;
  if (!/^\d+\.\d+\.\d+$/.test(next) || compare(next, current) <= 0) {
    throw new Error(`Expected a version greater than ${current}.`);
  }
  const source = notesPath(root, "unreleased");
  const target = notesPath(root, `v${next}`);
  const pending = path.join(path.dirname(source), "REGRESSIONS.md");
  const regressions = fs.existsSync(pending) ? fs.readFileSync(pending, "utf8").trim() : "";
  const notes = fs.readFileSync(source, "utf8").trim();
  if (!notes) throw new Error("Preencha changelogs/unreleased/CHANGELOG.md antes de mudar a versão.");
  // Reserve the entire folder before writing either file. Never merge into history.
  fs.mkdirSync(path.dirname(target));
  fs.writeFileSync(target, `${notes}\n`, { flag: "wx" });
  fs.writeFileSync(path.join(path.dirname(target), "REGRESSIONS.md"),
    `# Regressões da versão ${next}\n\n${regressions || "Nenhuma correção de regressão registrada nesta versão."}\n`,
    { flag: "wx" });
  fs.writeFileSync(pending, "");
  fs.writeFileSync(source, "");
}

export function buildChangelog(root: string) {
  const versions = fs.readdirSync(path.join(root, "changelogs"))
    .filter(name => /^v\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => compare(b, a));
  const sections = versions.map(folder => {
    const file = notesPath(root, folder);
    const body = fs.readFileSync(file, "utf8").trim();
    if (!body) throw new Error(`Empty changelog: ${file}`);
    return `## ${folder.slice(1)}\n\n${body}`;
  });
  if (!sections.length) throw new Error("No versioned changelogs found.");
  fs.writeFileSync(path.join(root, "vscode-extension", "CHANGELOG.md"),
    ["# Changelog", ...sections].join("\n\n") + "\n");
}

if (require.main === module) buildChangelog(path.resolve(__dirname, ".."));
