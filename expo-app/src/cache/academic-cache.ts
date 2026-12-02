import type { QueryClient, QueryKey } from "@tanstack/react-query";

export type CacheEntry = { key: QueryKey; data: unknown; updatedAt: number };
export type CacheStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
const domains = new Set(["schedule", "results", "courses"]);
const cacheKey = (owner: string) => `campusplus.academic.v1.${encodeURIComponent(owner)}`;
export const academicKey = (owner: string, domain: "schedule" | "results" | "courses", ...parts: string[]) =>
  ["academic", owner, domain, "v1", ...parts] as const;

function owned(key: unknown, owner: string): key is QueryKey {
  return Array.isArray(key) && key[0] === "academic" && key[1] === owner && domains.has(key[2]) && key[3] === "v1";
}
export function cacheSnapshot(client: QueryClient, owner: string): CacheEntry[] {
  return client
    .getQueryCache()
    .getAll()
    .filter((q) => owned(q.queryKey, owner) && q.state.data !== undefined && q.state.dataUpdatedAt > 0)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .slice(0, 104)
    .map((q) => ({ key: q.queryKey, data: q.state.data, updatedAt: q.state.dataUpdatedAt }));
}
export function parseCache(raw: string | null, owner: string): CacheEntry[] {
  try {
    const value = JSON.parse(raw ?? "null");
    if (value?.version !== 1 || value.owner !== owner || !Array.isArray(value.entries)) return [];
    return value.entries.filter(
      (entry: CacheEntry) =>
        owned(entry?.key, owner) &&
        Number.isFinite(entry.updatedAt) &&
        entry.updatedAt > 0 &&
        entry.updatedAt <= Date.now() + 60_000 &&
        (entry.key[2] === "results"
          ? entry.data &&
            typeof entry.data === "object" &&
            ["studyResults", "courseResults", "examResults"].every((k) =>
              Array.isArray((entry.data as Record<string, unknown>)[k]),
            )
          : Array.isArray(entry.data)),
    );
  } catch {
    return [];
  }
}

/** Serialized writes and revocable leases keep logout ahead of late network/disk work. */
export class AcademicCacheStore {
  private queue: Promise<unknown> = Promise.resolve();
  private epochs = new Map<string, number>();
  private storage: CacheStorage;
  constructor(storage: CacheStorage) {
    this.storage = storage;
  }
  lease(owner: string) {
    return this.epochs.get(owner) ?? 0;
  }
  async read(owner: string) {
    await this.queue.catch(() => {});
    return parseCache(await this.storage.getItem(cacheKey(owner)), owner);
  }
  write(owner: string, lease: number, entries: CacheEntry[]) {
    const task = this.queue
      .catch(() => {})
      .then(async () => {
        if (this.lease(owner) !== lease) return;
        await this.storage.setItem(cacheKey(owner), JSON.stringify({ version: 1, owner, entries }));
      });
    this.queue = task;
    return task;
  }
  clear(owner: string) {
    this.epochs.set(owner, this.lease(owner) + 1);
    const task = this.queue.catch(() => {}).then(() => this.storage.removeItem(cacheKey(owner)));
    this.queue = task;
    return task;
  }
}
