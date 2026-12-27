import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const ui = fs.readFileSync(path.resolve(__dirname, "../../../src/plugin-src/80_ui.lua"), "utf8");

test("Studio dock keeps paired controls inside cards at minimum, docked and floating widths", () => {
  // Evaluate the UDim2 scale and offsets used by the Luau helper without launching Studio.
  const size = ui.match(/local size = UDim2\.new\(([\d.]+), (-?\d+), 0, height\)/);
  const pos = ui.match(/local position = UDim2\.new\(column \* ([\d.]+), column == 0 and (\d+) or (\d+), 0, y\)/);
  assert.ok(size && pos);
  const cards = new Map<string, number[]>();
  for (const [, name, offset, height] of ui.matchAll(/local (\w+) = makeCard\([^,]+, UDim2\.new\(1, (-?\d+), 0, (\d+)\)/g)) {
    cards.set(name, [Number(offset), Number(height)]);
  }
  const buttons = [...ui.matchAll(/makeColumnButton\((\w+), "[^"]+", ([01]), (\d+), (\d+),/g)];
  assert.equal(buttons.length, 20);
  assert.match(ui, /makeColumnButton\(serviceCard, label, col, yPos, 26,/);
  for (const width of [360, 414, 415, 460, 768]) {
    for (const [card, [offset, height]] of cards) {
      const w = width + offset;
      const buttonWidth = Math.round(w * Number(size[1]) + Number(size[2]));
      const left = Number(pos[2]);
      const right = Math.round(w * Number(pos[1]) + Number(pos[3]));
      assert.ok(buttonWidth >= 140 && left >= 12 && right + buttonWidth <= w - 12, card);
      assert.ok(right - (left + buttonWidth) >= 7, card);
      const items = buttons.filter(b => b[1] === card);
      for (const [, , col, top, h] of items) {
        assert.ok(Number(top) + Number(h) <= height - 12, card);
        assert.ok(items.some(b => b[2] !== col && b[3] === top), card);
      }
      if (card === "advancedActions") assert.equal(new Set(items.map(b => b[3])).size, 4);
    }
    const nav = [...ui.matchAll(/makeButton\((homeHero|advancedHeader), "(?:Settings|Advanced)", UDim2\.fromOffset\((\d+), \d+\), UDim2\.new\(1, (-?\d+), 0, \d+\)/g)];
    assert.equal(nav.length, 3);
    for (const [, card, button, offset] of nav) {
      const w = width + cards.get(card)[0];
      assert.equal(w + Number(offset) + Number(button), w - 16);
    }
  }
});

test("short Studio docks can scroll down to the last control on all four pages", () => {
  assert.match(ui, /local page = Instance\.new\("ScrollingFrame"\)/);
  assert.match(ui, /page\.ScrollingDirection = Enum\.ScrollingDirection\.Y/);
  assert.match(ui, /page\.CanvasSize = UDim2\.fromOffset\(0, contentHeight\)/);
  const pages = [...ui.matchAll(/state\.ui\.(\w+Page) = makeScrollPage\(root, (\d+),/g)];
  assert.equal(pages.length, 4);
  for (const [, name, height] of pages) {
    const controls = ui.split(/\r?\n/).filter(line => line.includes(`(state.ui.${name},`));
    const bottoms = controls.map(line => line.match(/UDim2\.(?:new|fromOffset)\([^)]*, (\d+)\), UDim2\.fromOffset\(\d+, (\d+)\)/))
      .filter(Boolean).map(match => Number(match[1]) + Number(match[2]));
    assert.ok(bottoms.length > 0 && Math.max(...bottoms) <= Number(height) - 10, name);
  }
});
