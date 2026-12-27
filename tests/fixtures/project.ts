import * as fs from "node:fs";
import * as path from "node:path";

const { createTempDirectory } = require("../helpers/test-temp");
const { parseProjectFile } = require("../../src/daemon/project");

export function createProject(count: number, extra = {}) {
  const root = createTempDirectory("amarillo-fictional-");
  const mount = path.join(root, "sync", "ReplicatedStorage");
  fs.mkdirSync(mount, { recursive: true });
  const file = path.join(root, "Demo.project.json");
  fs.writeFileSync(file, JSON.stringify({
    name: "Demo",
    tree: { $className: "DataModel", ReplicatedStorage: { $path: "sync/ReplicatedStorage" } },
    ...extra
  }));
  const expected = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const name = `Module${i}`;
    const source = `-- teste de sincronização\nreturn ${i}`;
    expected.set(name, source);
    fs.writeFileSync(path.join(mount, `${name}.luau`), source);
  }
  return { root, mount, expected, project: parseProjectFile(file, root) };
}
