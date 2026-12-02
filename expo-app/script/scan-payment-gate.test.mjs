import test from "node:test";
import assert from "node:assert/strict";
import { ScanPaymentGate } from "../src/secanda/scan-payment-gate.ts";

test("a burst of camera frames produces one operation, including after success", () => {
  const gate = new ScanPaymentGate();
  assert.equal(gate.capture("terminal"), true);
  assert.equal(gate.capture("terminal"), false);
  const controller = gate.begin();
  assert.ok(controller);
  assert.equal(gate.begin(), null);
  assert.equal(gate.reset(), false);
  gate.finish(controller);
  assert.equal(gate.capture("terminal"), false);
  assert.equal(gate.reset(), true);
  assert.equal(gate.capture("next-terminal"), true);
});

test("cancellation retains the scan lock until the operation settles", () => {
  const gate = new ScanPaymentGate();
  gate.capture("terminal");
  const controller = gate.begin();
  gate.cancel();
  assert.equal(controller.signal.aborted, true);
  assert.equal(gate.begin(), null);
  gate.finish(new AbortController());
  assert.equal(gate.begin(), null);
  gate.finish(controller);
  assert.equal(gate.capture("terminal"), false);
  assert.ok(gate.begin(), "an explicit retry may start after settlement");
});

test("empty and oversized QR payloads do not consume the scanner", () => {
  const gate = new ScanPaymentGate();
  assert.equal(gate.capture("  "), false);
  assert.equal(gate.capture("x".repeat(8193)), false);
  assert.equal(gate.capture("terminal"), true);
});
