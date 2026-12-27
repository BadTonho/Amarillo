"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BridgeStateMachine } = require("../vscode-extension/bridge-state");

function fakeProcess() {
  return {
    killed: false,
    killCount: 0,
    kill() {
      this.killed = true;
      this.killCount += 1;
    }
  };
}

test("concurrent starts share one attempt and a failed start can be retried", async () => {
  const state = new BridgeStateMachine();
  let calls = 0;
  const start = async () => {
    if (++calls === 1) throw new Error("startup failed");
  };
  const pending = state.startOnce(start);
  assert.equal(state.startInProgress, true);
  assert.equal(state.startOnce(start), pending);
  await assert.rejects(pending, /startup failed/);
  assert.equal(state.startInProgress, false);
  await state.startOnce(start);
  assert.equal(calls, 2);
});

test("a live daemon can refuse connections before becoming ready", async () => {
  const state = new BridgeStateMachine();
  state.attachProcess(fakeProcess());
  let attempts = 0;
  const result = await state.waitForHealth(async () => {
    if (++attempts === 1) throw new Error("ECONNREFUSED");
    return { ok: attempts === 3 };
  }, 2000, 1);
  assert.equal(result.ok, true);
  assert.equal(attempts, 3);
});

test("startup stops waiting when the original process exits", async () => {
  const state = new BridgeStateMachine();
  state.attachProcess(fakeProcess());
  await assert.rejects(state.waitForHealth(async () => {
    state.killProcess();
    return { ok: true };
  }, 2000, 1), /stopped during startup/);
});

test("BridgeStateMachine owns daemon process lifecycle", () => {
  const state = new BridgeStateMachine();
  const proc = fakeProcess();

  state.transitionTo("starting");
  state.attachProcess(proc);

  assert.equal(state.daemonState, "running");
  assert.equal(state.hasLiveProcess, true);
  assert.equal(state.daemonProcess, proc);

  assert.equal(state.killProcess(), true);
  assert.equal(proc.killCount, 1);
  assert.equal(state.daemonState, "stopped");
  assert.equal(state.daemonProcess, null);
});

test("BridgeStateMachine marks spawn errors and close events without killing", () => {
  const state = new BridgeStateMachine();
  const proc = fakeProcess();

  state.attachProcess(proc);
  state.markProcessClosed("error");

  assert.equal(proc.killCount, 0);
  assert.equal(state.daemonState, "error");
  assert.equal(state.hasLiveProcess, false);

  state.attachProcess(proc);
  state.markProcessClosed("stopped");

  assert.equal(state.daemonState, "stopped");
  assert.equal(state.daemonProcess, null);
});

test("BridgeStateMachine dispose clears process, token, timers, and handshake state", () => {
  const state = new BridgeStateMachine();
  const proc = fakeProcess();
  state.attachProcess(proc);
  state.bridgeToken = "token";
  state.startPromptShown = true;
  state.offerRequested = true;
  state.offerRequestInFlight = true;

  state.dispose();

  assert.equal(proc.killCount, 1);
  assert.equal(state.bridgeToken, null);
  assert.equal(state.daemonState, "stopped");
  assert.equal(state.startPromptShown, false);
  assert.equal(state.offerRequested, false);
  assert.equal(state.offerRequestInFlight, false);
});
