import * as assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";

const { renderSidebarHtml, renderHistoryContent } = require("../../../vscode-extension/sidebar");
const entry = {
  id: "entry", relativePath: "Example.luau", action: "modify", canRevert: true,
  detail: { oldText: "return 1", newText: "return 2" }
};

test("history is opt-in, persists across renders and ignores responses after closing", () => {
  const html = renderSidebarHtml({ history: { entries: [entry] } });
  assert.match(html, /aria-expanded="false"\s+aria-controls="history-content">Show history/);
  assert.match(html, /id="history-content" hidden/);
  assert.doesNotMatch(html, /Example\.luau|Open Diff|return 2/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  let state;
  const messages = [];
  function mount() {
    let click: () => void;
    let receive;
    const toggle = {
      textContent: "Show history",
      addEventListener: (_, listener) => { click = listener; },
      setAttribute: (name, value) => { toggle[name] = value; },
      scrollIntoView() {}
    };
    const content = { hidden: true, innerHTML: "", set textContent(text) { this.innerHTML = text; } };
    runInNewContext(script, {
      crypto: { randomUUID },
      document: {
        getElementById: id => id === "history-toggle" ? toggle : content,
        querySelectorAll: () => [],
        addEventListener() {}
      },
      window: { addEventListener: (_, listener) => { receive = listener; } },
      acquireVsCodeApi: () => ({
        getState: () => state,
        setState: value => { state = value; },
        postMessage: message => messages.push(message)
      })
    });
    return { click, content, toggle, respond: id => receive({ data: {
      type: "historyLoaded", requestId: id, html: renderHistoryContent({ entries: [entry] })
    } }) };
  }
  const first = mount();
  assert.equal(messages.length, 0);
  first.click();
  assert.equal(messages[0].type, "loadHistory");
  assert.equal(first.toggle.textContent, "Hide history");
  assert.equal(first.content.hidden, false);
  first.respond(messages[0].requestId);
  assert.match(first.content.innerHTML, /Before[\s\S]*After[\s\S]*Open Diff[\s\S]*Revert/);
  const refreshed = mount();
  assert.equal(messages.length, 2);
  refreshed.click();
  refreshed.respond(messages[1].requestId);
  assert.equal(refreshed.content.hidden, true);
  assert.equal(refreshed.content.innerHTML, "");
  assert.equal(refreshed.toggle.textContent, "Show history");
  assert.equal(mount().content.hidden, true);
  assert.equal(messages.length, 2);
});

test("history limits previews and escapes filenames, snapshots and errors", () => {
  const body = renderHistoryContent({ entries: Array(12).fill({
    ...entry, relativePath: "<img>", detail: { newText: "<script>" }
  }) });
  assert.equal(body.match(/class="history-item"/g).length, 10);
  assert.doesNotMatch(body, /<img>|<script>/);
  assert.match(renderHistoryContent({ error: "<offline>" }), /&lt;offline&gt;/);
  assert.match(renderHistoryContent({ entries: [] }), /No recent file changes/);
});
