import { test } from "node:test";
import * as assert from "node:assert/strict";
import { createProject } from "../fixtures/project";
const { readLocalProjectState, readLocalProjectStateAsync } = require("../../src/daemon/project");
const { hashSnapshot } = require("../../src/daemon/lib/snapshot-hash");

// Median wall-clock limits in ms. Allow for shared runners and Windows file scanning.
for (const [count, readBudget, hashBudget] of [[8, 150, 10], [256, 800, 30], [2048, 5000, 100]]) {
  test(`snapshot round trip and time budgets for ${count} scripts`, async t => {
    const { project, expected } = createProject(count);
    const reads: number[] = [];
    const hashes: number[] = [];
    const initial = await readLocalProjectStateAsync(project);
    const digest = hashSnapshot(initial);
    for (let pass = 0; pass < 3; pass++) {
      const start = performance.now();
      const snapshot = readLocalProjectState(project);
      const read = performance.now();
      const hash = hashSnapshot(snapshot);
      reads.push(read - start);
      hashes.push(performance.now() - read);
      assert.equal(hash, digest);
      const nodes = snapshot.mounts[0].children;
      assert.equal(nodes.length, count);
      assert.deepEqual(new Map(nodes.map(node => [node.name, node.source])), expected);
    }
    const median = (values: number[]) => values.sort((a,b) => a - b)[1];
    const read = median(reads);
    const hash = median(hashes);
    t.diagnostic(`PERF ${count} scripts | leitura ${read.toFixed(1)} / ${readBudget} ms | hash ${hash.toFixed(1)} / ${hashBudget} ms`);
    assert.ok(read <= readBudget, `Read took ${read} ms`);
    assert.ok(hash <= hashBudget, `Hash took ${hash} ms`);
  });
}
