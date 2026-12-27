import * as fs from "node:fs";
import * as path from "node:path";
import { run } from "node:test";
import { inspect } from "node:util";
import { execFileSync } from "node:child_process";

const root = path.resolve(__dirname, "..");
const version = require("../amarillo-version.json").extensionVersion;
const suites = ["regression/connection", "regression/synchronization", "regression/extension",
  "regression/mcp", "integration", "compatibility", "performance"];

async function main() {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid manifest version");
  const dir = path.join(root, "tests");
  const files = fs.readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter(file => file.endsWith(".test.ts"))
    .map(file => path.resolve(dir, file.replace(/\.ts$/, ".js"))).sort();
  for (const suite of suites) {
    if (!files.some(file => file.startsWith(path.join(dir, suite) + path.sep))) {
      throw new Error(`Missing required test suite: ${suite}`);
    }
  }
  const started = Date.now();
  const results: string[] = [];
  const metrics: string[] = [];
  const executed = new Set<string>();
  let failures = 0;
  for await (const event of run({ files, concurrency: 4 })) {
    const { type, data } = event;
    if (type === "test:diagnostic" && data.message.startsWith("PERF ")) {
      metrics.push(data.message.slice(5));
      console.log(data.message);
    }
    if (type === "test:stderr" || type === "test:stdout") process.stdout.write(data.message);
    if (type !== "test:pass" && type !== "test:fail") continue;
    const ok = type === "test:pass" && !data.skip && !data.todo;
    const file = data.file ? path.resolve(data.file) : "";
    if (file) executed.add(file);
    const label = `${ok ? "OK" : "FALHA"} ${data.name}`;
    console.log(label);
    results.push(`- ${label} (${Math.round(data.details.duration_ms)} ms)`);
    if (!ok) {
      failures++;
      console.error(inspect(data.details.error ?? "Skipped or todo", { depth: 6 }));
    }
  }
  for (const file of files) {
    if (!executed.has(file)) {
      console.error("No tests reported for", file);
      failures++;
    }
  }
  if (metrics.length < 3) {
    console.error("Missing snapshot performance measurements");
    failures++;
  }
  let revision = process.env.GITHUB_SHA;
  if (!revision) {
    try {
      revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch { revision = "local"; }
  }
  const summary = `${results.length} testes, ${failures} falhas, ${((Date.now() - started) / 1000).toFixed(1)} s`;
  const report = [
    `# Amarillo v${version} — ${failures ? "Falha" : "Aprovado"}`, "",
    summary, "", `${process.platform} / ${process.arch} / Node ${process.version} / ${new Date().toISOString()}`,
    "", `${process.env.GITHUB_SHA ? "Commit" : "Execução local com base em"} ${revision}`, "",
    "## Desempenho", "", "Mediana de três execuções e limite em milissegundos.", "",
    ...metrics.map(metric => `- ${metric}`), "", "## Testes", "", ...results, ""
  ].join("\n");
  const dest = path.join(root, "dist", "reports", `v${version}`);
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, "TEST-REPORT.md"), report);
  console.log(summary, dest);
  if (failures) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
