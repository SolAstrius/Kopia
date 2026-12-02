import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { AcademicCacheStore, academicKey, cacheSnapshot, parseCache } from "../src/cache/academic-cache.ts";
function storage() {
  const map = new Map();
  return {
    map,
    async getItem(k) {
      return map.get(k) ?? null;
    },
    async setItem(k, v) {
      map.set(k, v);
    },
    async removeItem(k) {
      map.delete(k);
    },
  };
}

test("cold start restores results, exams, courses and weeks with original timestamps, excluding credentials and other accounts", async () => {
  const disk = storage(),
    store = new AcademicCacheStore(disk),
    client = new QueryClient();
  const timestamp = Date.now() - 86400000;
  client.setQueryData(academicKey("alice", "schedule", "2026-03-09"), [{ id: "lesson" }], { updatedAt: timestamp });
  client.setQueryData(
    academicKey("alice", "results", "default"),
    { studyResults: [], courseResults: [{ id: "course" }], examResults: [{ id: "exam" }] },
    { updatedAt: timestamp },
  );
  client.setQueryData(academicKey("alice", "courses"), [{ id: "course" }], { updatedAt: timestamp });
  client.setQueryData(academicKey("bob", "schedule", "2026-03-09"), [{ id: "private-bob" }]);
  client.setQueryData(["wallet", "secret"], { sessionToken: "private-token" });
  await store.write("alice", store.lease("alice"), cacheSnapshot(client, "alice"));
  const fresh = new QueryClient();
  for (const entry of await store.read("alice"))
    fresh.setQueryData(entry.key, entry.data, { updatedAt: entry.updatedAt });
  assert.equal(fresh.getQueryCache().getAll().length, 3);
  assert.equal(fresh.getQueryState(academicKey("alice", "results", "default")).dataUpdatedAt, timestamp);
  assert.equal(fresh.getQueryData(academicKey("alice", "results", "default")).examResults[0].id, "exam");
  assert.equal([...disk.map.values()].join("").includes("private-"), false);
  assert.deepEqual(await store.read("bob"), []);
  client.clear();
  fresh.clear();
});

test("failed refresh preserves saved content; corrupt or mismatched cache is ignored", async () => {
  const client = new QueryClient();
  const key = academicKey("alice", "courses");
  client.setQueryData(key, [{ id: "cached" }], { updatedAt: 10 });
  await client
    .fetchQuery({ queryKey: key, queryFn: () => Promise.reject(new Error("offline")), retry: false })
    .catch(() => {});
  assert.equal(cacheSnapshot(client, "alice")[0].data[0].id, "cached");
  assert.deepEqual(parseCache("{broken", "alice"), []);
  assert.deepEqual(
    parseCache(JSON.stringify({ version: 1, owner: "bob", entries: cacheSnapshot(client, "alice") }), "alice"),
    [],
  );
  client.clear();
});

test("logout revokes queued and late writes, and deletes the local copy", async () => {
  const disk = storage(),
    store = new AcademicCacheStore(disk),
    lease = store.lease("alice");
  const entry = { key: academicKey("alice", "courses"), data: [], updatedAt: Date.now() };
  const pending = store.write("alice", lease, [entry]);
  await store.clear("alice");
  await pending;
  await store.write("alice", lease, [entry]);
  assert.deepEqual(await store.read("alice"), []);
  await store.write("alice", store.lease("alice"), [entry]);
  assert.equal((await store.read("alice")).length, 1);
});
