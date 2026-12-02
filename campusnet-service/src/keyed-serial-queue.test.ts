import assert from "node:assert/strict";
import test from "node:test";
import { KeyedSerialQueue } from "./keyed-serial-queue.js";

test("serializes mutations for one upstream session", async () => {
  const queue = new KeyedSerialQueue();
  const order: string[] = [];
  let releaseFirst!: () => void;
  let markStarted!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });

  const first = queue.run("session", async () => {
    order.push("first:start");
    markStarted();
    await firstGate;
    order.push("first:end");
  });
  const second = queue.run("session", async () => {
    order.push("second:start");
    order.push("second:end");
  });

  await started;
  assert.deepEqual(order, ["first:start"]);
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first:start", "first:end", "second:start", "second:end"]);
});

test("a failed mutation does not strand the next operation", async () => {
  const queue = new KeyedSerialQueue();
  const failed = queue.run("session", async () => {
    throw new Error("refresh failed");
  });
  const recovered = queue.run("session", async () => "fresh session");
  await assert.rejects(failed, /refresh failed/u);
  assert.equal(await recovered, "fresh session");
});
