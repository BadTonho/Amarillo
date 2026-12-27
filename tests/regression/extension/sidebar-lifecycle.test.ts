import * as assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const { SidebarLifecycleController } = require("../../../vscode-extension/sidebar-controller");
const { renderSidebarHtml } = require("../../../vscode-extension/sidebar");

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockView() {
  const posted: unknown[] = [];
  let htmlWrites = 0;
  let currentHtml = "";
  return {
    visible: true,
    posted,
    get htmlWrites() {
      return htmlWrites;
    },
    webview: {
      get html() {
        return currentHtml;
      },
      set html(value: string) {
        htmlWrites += 1;
        currentHtml = value;
      },
      async postMessage(message: unknown) {
        posted.push(message);
      }
    }
  };
}

test("sidebar refresh ignores completions after view disposal or replacement and discards stale refreshes", async () => {
  const firstRead = createDeferred<any>();
  const secondRead = createDeferred<any>();
  let callIndex = 0;

  const controller = new SidebarLifecycleController({
    readRuntimeState: () => {
      callIndex += 1;
      return callIndex === 1 ? firstRead.promise : secondRead.promise;
    },
    getSidebarState: async (runtimeState) => runtimeState,
    renderLoadingHtml: () => "<loading>",
    renderStateHtml: (state: any) => `<state:${state.tag}>`,
    renderErrorHtml: (error: any) => `<error:${error.message}>`,
    renderFatalHtml: (error: any) => `<fatal:${error.message}>`,
    getBridgeSettings: () => ({ workspaceRoot: "D:/workspace", host: "127.0.0.1", port: 8323 }),
    fetchDaemonHealth: async () => ({ ok: true, workspaceRoot: "D:/workspace" }),
    daemonMatchesWorkspace: () => true,
    samePath: (a, b) => a.toLowerCase() === b.toLowerCase(),
    fetchRecentActivity: async () => [],
    renderHistoryContent: () => "<history>",
    errorMessage: (error: any) => String(error?.message || error)
  });

  // 1. Overlapping refreshes: second finishes first, slow first must NOT overwrite second.
  const view1 = createMockView();
  controller.attachView(view1);
  const p1 = controller.refresh();
  const p2 = controller.refresh();

  secondRead.resolve({ tag: "newer", settings: { workspaceRoot: "D:/workspace", host: "127.0.0.1", port: 8323 }, health: { ok: true } });
  await p2;
  assert.equal(view1.webview.html, "<state:newer>");

  firstRead.resolve({ tag: "stale", settings: { workspaceRoot: "D:/workspace", host: "127.0.0.1", port: 8323 }, health: { ok: true } });
  const staleResult = await p1;
  assert.equal(staleResult, null);
  assert.equal(view1.webview.html, "<state:newer>");

  // 2. Disposing the view mid-refresh (including rejection) never throws or mutates html.
  const thirdRead = createDeferred<any>();
  controller.deps.readRuntimeState = () => thirdRead.promise;
  const writesBeforeDispose = view1.htmlWrites;
  const p3 = controller.refresh();
  controller.detachView(view1);
  thirdRead.reject(new Error("boom after dispose"));
  const disposedResult = await p3;
  assert.equal(disposedResult, null);
  assert.equal(view1.htmlWrites, writesBeforeDispose);
});

test("history loading reuses refresh health only for matching refresh, workspace, and address", async () => {
  let healthCalls = 0;
  let currentSettings = { workspaceRoot: "D:/workspace", host: "127.0.0.1", port: 8323 };
  const controller = new SidebarLifecycleController({
    readRuntimeState: async () => ({
      settings: { ...currentSettings },
      health: { ok: true, workspaceRoot: currentSettings.workspaceRoot }
    }),
    getSidebarState: async (runtimeState) => runtimeState,
    renderLoadingHtml: () => "<loading>",
    renderStateHtml: () => "<ready>",
    renderErrorHtml: () => "<error>",
    renderFatalHtml: () => "<fatal>",
    getBridgeSettings: () => ({ ...currentSettings }),
    fetchDaemonHealth: async () => {
      healthCalls += 1;
      return { ok: true, workspaceRoot: currentSettings.workspaceRoot };
    },
    daemonMatchesWorkspace: (settings, health) => Boolean(health?.ok && health.workspaceRoot === settings.workspaceRoot),
    samePath: (a, b) => a.toLowerCase() === b.toLowerCase(),
    fetchRecentActivity: async () => [{ id: "1" }],
    renderHistoryContent: ({ entries, error }) => error ? `<err:${error}>` : `<entries:${entries?.length || 0}>`,
    errorMessage: (error: any) => String(error?.message || error)
  });

  const view = createMockView();
  controller.attachView(view);
  await controller.refresh();

  // Same refresh + same workspace/host/port -> reuses refresh health without calling fetchDaemonHealth
  await controller.loadHistory("req-1", { fromRefresh: true });
  assert.equal(healthCalls, 0);
  assert.equal((view.posted[0] as any).html, "<entries:1>");

  // Manual toggle click (fromRefresh: false) -> fetches fresh health
  await controller.loadHistory("req-2", { fromRefresh: false });
  assert.equal(healthCalls, 1);

  // Port changed since refresh -> must NOT reuse cached health even when fromRefresh is true
  currentSettings = { workspaceRoot: "D:/workspace", host: "127.0.0.1", port: 8324 };
  await controller.loadHistory("req-3", { fromRefresh: true });
  assert.equal(healthCalls, 2);

  // Workspace changed since refresh -> must NOT reuse cached health
  currentSettings = { workspaceRoot: "D:/other-workspace", host: "127.0.0.1", port: 8323 };
  await controller.loadHistory("req-4", { fromRefresh: true });
  assert.equal(healthCalls, 3);
});

test("sidebar webview script preserves scroll position and Place Sync form drafts across refreshes", () => {
  const html = renderSidebarHtml({});
  const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
  let savedState: Record<string, unknown> | undefined;
  const scrolledTo: Array<[number, number]> = [];
  const posted: unknown[] = [];

  function mount(initialScrollY = 0) {
    const windowListeners = new Map<string, (...args: any[]) => void>();
    const docListeners = new Map<string, (...args: any[]) => void>();
    const toggle = {
      textContent: "Show history",
      addEventListener() {},
      setAttribute() {},
      scrollIntoView() {}
    };
    const content = { hidden: true, innerHTML: "", set textContent(text: string) { this.innerHTML = text; } };

    const placeNameInput = { value: "", matches: () => false, closest: () => form };
    const placeIdInput = { value: "", matches: () => false, closest: () => form };
    const form: any = {
      dataset: { placeSyncMode: "create" },
      closest: () => ({ dataset: { placeSyncState: JSON.stringify({ create: { baseMountIds: [], exclusiveMountIds: [] }, mountOptions: [] }) } }),
      querySelector: (selector: string) => {
        if (selector === "[data-place-sync-place-name]") return placeNameInput;
        if (selector === "[data-place-sync-place-id]") return placeIdInput;
        return null;
      },
      querySelectorAll: () => []
    };

    const win: any = {
      scrollY: initialScrollY,
      scrollTo: (x: number, y: number) => scrolledTo.push([x, y]),
      addEventListener: (event: string, listener: (...args: any[]) => void) => windowListeners.set(event, listener)
    };

    runInNewContext(script, {
      crypto: { randomUUID },
      document: {
        getElementById: (id: string) => (id === "history-toggle" ? toggle : content),
        querySelectorAll: (selector: string) => (selector === "[data-place-sync-form]" ? [form] : []),
        addEventListener: (event: string, listener: (...args: any[]) => void) => docListeners.set(event, listener)
      },
      window: win,
      acquireVsCodeApi: () => ({
        getState: () => savedState,
        setState: (next: Record<string, unknown>) => {
          savedState = next;
        },
        postMessage: (msg: unknown) => posted.push(msg)
      })
    });

    return { win, windowListeners, docListeners, placeNameInput, placeIdInput, form };
  }

  const first = mount();
  first.win.scrollY = 240;
  first.windowListeners.get("scroll")!();
  first.placeNameInput.value = "BossArena";
  first.placeIdInput.value = "987654321";
  first.docListeners.get("input")!({ target: first.placeNameInput });

  // Simulate full HTML re-render (second mount)
  const second = mount();
  assert.deepEqual(scrolledTo, [[0, 240]]);
  assert.equal(second.placeNameInput.value, "BossArena");
  assert.equal(second.placeIdInput.value, "987654321");

  // Submitting clears the saved draft
  second.docListeners.get("submit")!({ target: second.placeNameInput, preventDefault() {} });
  const third = mount();
  assert.equal(third.placeNameInput.value, "");
  assert.equal(third.placeIdInput.value, "");
});
