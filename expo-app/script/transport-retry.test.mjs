import assert from "node:assert/strict";
import test from "node:test";
import {
  isCancellation,
  isNameResolutionFailure,
  isTransientTransportFailure,
  withTransportRetries,
} from "../src/api/transport-retry.ts";

// Messages copied verbatim from field diagnostic reports.
const ANDROID_DNS =
  'fetch failed: java.net.UnknownHostException: Unable to resolve host "kopia.ink": No address associated with hostname';
const ANDROID_CONNECT = "fetch failed: java.net.ConnectException: Failed to connect to kopia.ink/104.21.80.111:443";
const IOS_LOST =
  "fetch failed: UnexpectedException: The network connection was lost. (at ExpoModulesCore/Promise.swift:56)";
const IOS_OFFLINE =
  "fetch failed: UnexpectedException: The Internet connection appears to be offline. (at ExpoModulesCore/Promise.swift:56)";
const IOS_CANCELLED =
  "fetch failed: FetchRequestCanceledException: Fetch request has been canceled (at Expo/NativeResponse.swift:63)";

const noSleep = async () => {};
const fixedRandom = () => 0.5;

test("classifies the transport faults actually seen in the field as transient", () => {
  for (const message of [ANDROID_DNS, ANDROID_CONNECT, IOS_LOST, IOS_OFFLINE]) {
    assert.equal(isTransientTransportFailure(new Error(message)), true, message);
  }
});

test("never treats a cancellation as a retryable fault", () => {
  assert.equal(isTransientTransportFailure(new Error(IOS_CANCELLED)), false);
  assert.equal(isCancellation(new Error(IOS_CANCELLED)), true);
  const aborted = new Error("The operation was aborted.");
  aborted.name = "AbortError";
  assert.equal(isTransientTransportFailure(aborted), false);
  assert.equal(isCancellation(aborted), true);
});

test("identifies a resolver failure separately from other transport faults", () => {
  assert.equal(isNameResolutionFailure(new Error(ANDROID_DNS)), true);
  assert.equal(isNameResolutionFailure(new Error(ANDROID_CONNECT)), false);
  assert.equal(isNameResolutionFailure(new Error(IOS_OFFLINE)), false);
});

test("does not retry an application error such as HTTP 401", () => {
  assert.equal(isTransientTransportFailure(new Error("CampusNet request failed (401).")), false);
});

test("recovers from a transient DNS blip within the attempt budget", async () => {
  let calls = 0;
  const retries = [];
  const value = await withTransportRetries(
    async () => {
      calls += 1;
      if (calls < 3) throw new Error(ANDROID_DNS);
      return "ok";
    },
    { sleep: noSleep, random: fixedRandom, onRetry: (info) => retries.push(info.attempt) },
  );
  assert.equal(value, "ok");
  assert.equal(calls, 3);
  assert.deepEqual(retries, [1, 2]);
});

test("gives up after the attempt budget and surfaces the original fault", async () => {
  let calls = 0;
  await assert.rejects(
    withTransportRetries(
      async () => {
        calls += 1;
        throw new Error(ANDROID_DNS);
      },
      { sleep: noSleep, random: fixedRandom },
    ),
    /UnknownHostException/u,
  );
  assert.equal(calls, 3, "three attempts total, not an unbounded loop");
});

test("a single-attempt budget performs exactly one call — the payment guarantee", async () => {
  let calls = 0;
  await assert.rejects(
    withTransportRetries(
      async () => {
        calls += 1;
        throw new Error(ANDROID_DNS);
      },
      { attempts: 1, sleep: noSleep },
    ),
    /UnknownHostException/u,
  );
  assert.equal(calls, 1, "a payment check-in must never be replayed automatically");
});

test("stops immediately when the caller aborts", async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(
    withTransportRetries(
      async () => {
        calls += 1;
        controller.abort();
        throw new Error(ANDROID_DNS);
      },
      { signal: controller.signal, sleep: noSleep },
    ),
    /UnknownHostException/u,
  );
  assert.equal(calls, 1);
});

test("backoff grows exponentially and stays inside the jitter window", async () => {
  const delays = [];
  await assert.rejects(
    withTransportRetries(
      async () => {
        throw new Error(ANDROID_DNS);
      },
      {
        attempts: 5,
        baseDelayMs: 400,
        maxDelayMs: 4_000,
        random: () => 1,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    ),
    /UnknownHostException/u,
  );
  assert.deepEqual(delays, [400, 800, 1600, 3200]);
});

test("jitter keeps every delay within half of its ceiling", async () => {
  const delays = [];
  await assert.rejects(
    withTransportRetries(
      async () => {
        throw new Error(ANDROID_DNS);
      },
      {
        attempts: 4,
        baseDelayMs: 400,
        random: () => 0,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    ),
    /UnknownHostException/u,
  );
  assert.deepEqual(delays, [200, 400, 800]);
});

test("passes a non-transient failure straight through without retrying", async () => {
  let calls = 0;
  await assert.rejects(
    withTransportRetries(
      async () => {
        calls += 1;
        throw new Error("CampusNet returned an incomplete page.");
      },
      { sleep: noSleep },
    ),
    /incomplete page/u,
  );
  assert.equal(calls, 1);
});
