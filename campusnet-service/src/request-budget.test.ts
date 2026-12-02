import assert from "node:assert/strict";
import test from "node:test";
import { requestSource, RequestBudget, RequestRateError } from "./request-budget.js";

test("request budgets recover after the window without affecting other clients", () => {
  let now = Date.UTC(2026, 0, 1);
  const budget = new RequestBudget(() => now);
  budget.consume("first", 1);
  assert.throws(
    () => budget.consume("first", 1),
    (error) => error instanceof RequestRateError && error.retryAfterSeconds === 60,
  );
  budget.consume("second", 1);
  now += 60_000;
  assert.doesNotThrow(() => budget.consume("first", 1));
});

test("only a configured immediate proxy can supply the client address", () => {
  const trusted = new Set(["127.0.0.1"]);
  assert.deepEqual(requestSource("::ffff:127.0.0.1", "192.0.2.1, 198.51.100.1", trusted), {
    key: "198.51.100.1",
    shared: false,
  });
  assert.deepEqual(requestSource("192.0.2.2", "198.51.100.1", trusted), { key: "192.0.2.2", shared: false });
  assert.deepEqual(requestSource("172.17.0.1", "198.51.100.1", trusted), { key: "172.17.0.1", shared: true });
});
