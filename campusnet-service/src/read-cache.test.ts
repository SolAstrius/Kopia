import assert from "node:assert/strict";
import test from "node:test";
import { ReadCache, cacheKey } from "./read-cache.js";

test("collapses a repeated poll into one upstream read until the window expires", async () => {
  let clock = 1_000;
  let upstreamCalls = 0;
  const cache = new ReadCache(60_000, 500, () => clock);
  const load = async () => {
    upstreamCalls += 1;
    return `results-${upstreamCalls}`;
  };

  assert.equal(await cache.read("user results", load), "results-1");
  clock += 30_000;
  assert.equal(await cache.read("user results", load), "results-1");
  assert.equal(upstreamCalls, 1, "a poll inside the window must not reach CampusNet");

  clock += 31_000;
  assert.equal(await cache.read("user results", load), "results-2");
  assert.equal(upstreamCalls, 2, "the read must refresh once the window expires");
});

test("deduplicates concurrent identical reads into a single upstream request", async () => {
  let upstreamCalls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const cache = new ReadCache(60_000);
  const load = async () => {
    upstreamCalls += 1;
    await gate;
    return "shared";
  };

  const [first, second, third] = [
    cache.read("user results", load),
    cache.read("user results", load),
    cache.read("user results", load),
  ];
  release();
  assert.deepEqual(await Promise.all([first, second, third]), ["shared", "shared", "shared"]);
  assert.equal(upstreamCalls, 1, "overlapping screens must share one CampusNet crawl");
});

test("never serves one account's data to another", async () => {
  const cache = new ReadCache(60_000);
  assert.equal(await cache.read(cacheKey("cloud:alice", "results"), async () => "alice"), "alice");
  assert.equal(await cache.read(cacheKey("cloud:bob", "results"), async () => "bob"), "bob");
  assert.equal(await cache.read(cacheKey("cloud:alice", "results"), async () => "unused"), "alice");
});

test("keeps a private-mode session in its own partition", async () => {
  const cache = new ReadCache(60_000);
  assert.equal(await cache.read(cacheKey("cloud:alice", "results"), async () => "cloud"), "cloud");
  assert.equal(await cache.read(cacheKey("private:alice", "results"), async () => "private"), "private");
});

test("separates distinct query arguments", async () => {
  const cache = new ReadCache(60_000);
  assert.equal(await cache.read(cacheKey("cloud:alice", "results", "study-1"), async () => "one"), "one");
  assert.equal(await cache.read(cacheKey("cloud:alice", "results", "study-2"), async () => "two"), "two");
  assert.equal(await cache.read(cacheKey("cloud:alice", "results", undefined), async () => "default"), "default");
});

test("does not cache a failed read, and retries on the next request", async () => {
  let attempts = 0;
  const cache = new ReadCache(60_000);
  const load = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("CampusNet unavailable");
    return "recovered";
  };

  await assert.rejects(cache.read("user results", load), /CampusNet unavailable/u);
  assert.equal(await cache.read("user results", load), "recovered");
  assert.equal(cache.size(), 1);
});

test("shares a failure with the callers already waiting on it", async () => {
  let upstreamCalls = 0;
  let fail!: (error: Error) => void;
  const gate = new Promise<string>((_resolve, reject) => {
    fail = reject;
  });
  const cache = new ReadCache(60_000);
  const load = async () => {
    upstreamCalls += 1;
    return gate;
  };

  const first = cache.read("user results", load);
  const second = cache.read("user results", load);
  fail(new Error("upstream down"));
  await assert.rejects(first, /upstream down/u);
  await assert.rejects(second, /upstream down/u);
  assert.equal(upstreamCalls, 1);
});

test("drops every entry for one subject without touching another", async () => {
  const cache = new ReadCache(60_000);
  await cache.read(cacheKey("cloud:alice", "results"), async () => "alice-results");
  await cache.read(cacheKey("cloud:alice", "courses"), async () => "alice-courses");
  await cache.read(cacheKey("cloud:bob", "results"), async () => "bob-results");

  cache.invalidateSubject("cloud:alice");

  assert.equal(await cache.read(cacheKey("cloud:alice", "results"), async () => "fresh"), "fresh");
  assert.equal(await cache.read(cacheKey("cloud:bob", "results"), async () => "unused"), "bob-results");
});

test("bounds retained entries so a long-running process cannot grow without limit", async () => {
  let clock = 0;
  const cache = new ReadCache(60_000, 10, () => clock);
  for (let index = 0; index < 50; index += 1) {
    clock += 1;
    await cache.read(`user results ${index}`, async () => index);
  }
  assert.ok(cache.size() <= 10, `expected at most 10 retained entries, saw ${cache.size()}`);
});
