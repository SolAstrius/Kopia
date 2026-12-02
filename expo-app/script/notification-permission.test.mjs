import assert from "node:assert/strict";
import test from "node:test";
import { NotificationPermissionOnce } from "../src/notifications/permission-once.ts";
const unknown = { granted: false, status: "undetermined", canAskAgain: true };
const denied = { granted: false, status: "denied", canAskAgain: false };
const granted = { granted: true, status: "granted", canAskAgain: true };
function fixture() {
  const values = new Map();
  let asks = 0;
  return {
    values,
    storage: {
      async getItem(key) {
        return values.get(key) ?? null;
      },
      async setItem(key, value) {
        values.set(key, value);
      },
    },
    api: {
      async get() {
        return unknown;
      },
      async request() {
        asks++;
        return denied;
      },
    },
    asks: () => asks,
  };
}
test("one prompt across concurrent foreground events, relaunch and account changes", async () => {
  const f = fixture(),
    gate = new NotificationPermissionOnce(f.storage);
  assert.deepEqual(await Promise.all([gate.allowed(f.api, () => true), gate.allowed(f.api, () => true)]), [
    false,
    false,
  ]);
  assert.equal(await new NotificationPermissionOnce(f.storage).allowed(f.api, () => true), false);
  assert.equal(f.asks(), 1);
});
test("existing system denial never asks; existing grant registers without a prompt", async () => {
  const f = fixture(),
    gate = new NotificationPermissionOnce(f.storage);
  assert.equal(await gate.allowed({ ...f.api, get: async () => denied }, () => true), false);
  assert.equal(await gate.allowed({ ...f.api, get: async () => granted }, () => true), true);
  assert.equal(f.asks(), 0);
});
test("a failed request is still remembered, including after process restart", async () => {
  const f = fixture();
  let requests = 0;
  const api = {
    get: async () => unknown,
    request: async () => {
      requests++;
      throw new Error("interrupted");
    },
  };
  await assert.rejects(
    new NotificationPermissionOnce(f.storage).allowed(api, () => true),
    /interrupted/,
  );
  assert.equal(await new NotificationPermissionOnce(f.storage).allowed(api, () => true), false);
  assert.equal(requests, 1);
});
test("inactive or logged-out app does not consume the one-time invitation", async () => {
  const f = fixture(),
    gate = new NotificationPermissionOnce(f.storage);
  assert.equal(await gate.allowed(f.api, () => false), false);
  assert.equal(f.values.size, 0);
  await gate.allowed(f.api, () => true);
  assert.equal(f.asks(), 1);
});
test("failed persistence cannot cause an unremembered prompt", async () => {
  const f = fixture();
  const gate = new NotificationPermissionOnce({
    ...f.storage,
    setItem: async () => {
      throw new Error("disk unavailable");
    },
  });
  await assert.rejects(
    gate.allowed(f.api, () => true),
    /disk unavailable/,
  );
  assert.equal(f.asks(), 0);
});

test("iOS token event during getDevicePushToken does not start another registration", async () => {
  const { PushTokenCache } = await import("../src/notifications/push-token-cache.ts");
  const cache = new PushTokenCache();
  let reads = 0,
    events = 0;
  const read = async () => {
    reads++;
    if (cache.observe("apns-a")) events++;
    return "apns-a";
  };
  assert.equal(await cache.get(read), "apns-a");
  for (let i = 0; i < 100; i++) assert.equal(await cache.get(read), "apns-a");
  assert.equal(reads, 1);
  assert.equal(events, 1);
  assert.equal(cache.observe("apns-a"), false);
  assert.equal(cache.observe("apns-b"), true);
  assert.equal(await cache.get(read), "apns-b");
});
test("token rotation wins over an older in-flight token response", async () => {
  const { PushTokenCache } = await import("../src/notifications/push-token-cache.ts");
  const cache = new PushTokenCache();
  let finish;
  const pending = cache.get(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  cache.observe("new-token");
  finish("old-token");
  assert.equal(await pending, "new-token");
});
