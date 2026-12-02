import assert from "node:assert/strict";
import test from "node:test";
import {
  clearSocialCache,
  parseSocialCache,
  scrubSocialCaches,
  serializeSocialCache,
  socialCacheKey,
} from "../src/cache/social-cache.ts";

test("startup removes old tokens while preserving offline feeds for every account", async () => {
  const alice = socialCacheKey("alice", "global");
  const bob = socialCacheKey("bob", "confessions");
  const oldSnapshot = (owner) => ({
    owner,
    updatedAt: 123,
    data: {
      pages: [{ data: [{ id: "message" }], nextCursor: "older", sessionToken: "old-session" }],
      pageParams: [undefined],
    },
  });
  const disk = new Map([
    [alice, JSON.stringify(oldSnapshot("alice"))],
    [bob, JSON.stringify(oldSnapshot("bob"))],
    ["preferences", "unchanged"],
  ]);
  const storage = {
    getAllKeys: async () => [...disk.keys()],
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => disk.set(key, value),
    removeItem: async (key) => disk.delete(key),
  };
  await scrubSocialCaches(storage);
  assert.equal(disk.get(alice), serializeSocialCache(oldSnapshot("alice")));
  assert.equal(disk.get(bob), serializeSocialCache(oldSnapshot("bob")));
  assert.equal(disk.get(alice).includes("old-session"), false);
  assert.deepEqual(parseSocialCache(disk.get(alice)).data.pages[0], { data: [{ id: "message" }], nextCursor: "older" });
  await clearSocialCache(storage, "alice");
  assert.equal(disk.has(alice), false);
  assert.equal(disk.has(bob), true);
  assert.equal(disk.get("preferences"), "unchanged");
});
