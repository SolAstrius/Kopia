import type { InfiniteData } from "@tanstack/react-query";
import type { ChatMessage, Confession } from "@/api/types";

export type FeedPage = { data: (ChatMessage | Confession)[]; nextCursor: string | null };

type Snapshot = { owner: string; updatedAt: number; data: InfiniteData<FeedPage> };
type Storage = {
  getAllKeys(): Promise<string[]>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

const PREFIX = "kopia.social.v1.";

export function socialCacheKey(owner: string, room: "global" | "confessions") {
  return `${PREFIX}${owner}.${room}`;
}

function safeSnapshot({ owner, updatedAt, data }: Snapshot): Snapshot {
  return {
    owner,
    updatedAt,
    data: {
      pages: data.pages.map(({ data, nextCursor }) => ({
        data,
        nextCursor: typeof nextCursor === "string" ? nextCursor : null,
      })),
      pageParams: data.pageParams.map((cursor) => (typeof cursor === "string" ? cursor : undefined)),
    },
  };
}

export function serializeSocialCache(snapshot: Snapshot): string {
  return JSON.stringify(safeSnapshot(snapshot));
}

export function parseSocialCache(raw: string | null): Snapshot | null {
  try {
    const snapshot = JSON.parse(raw ?? "null") as Snapshot | null;
    if (
      !snapshot ||
      typeof snapshot.owner !== "string" ||
      !Number.isFinite(snapshot.updatedAt) ||
      !Array.isArray(snapshot.data?.pages) ||
      !snapshot.data.pages.every((page) => page && Array.isArray(page.data)) ||
      !Array.isArray(snapshot.data.pageParams)
    )
      return null;
    return safeSnapshot(snapshot);
  } catch {
    return null;
  }
}

export async function scrubSocialCaches(storage: Storage): Promise<void> {
  const keys = await storage.getAllKeys();
  await Promise.allSettled(
    keys
      .filter((key) => key.startsWith(PREFIX))
      .map(async (key) => {
        const raw = await storage.getItem(key);
        if (raw === null) return;
        const snapshot = parseSocialCache(raw);
        if (!snapshot) return storage.removeItem(key);
        const safe = serializeSocialCache(snapshot);
        if (safe !== raw) await storage.setItem(key, safe);
      }),
  );
}

export async function clearSocialCache(storage: Storage, owner: string | undefined): Promise<void> {
  if (!owner) return;
  await Promise.allSettled([
    storage.removeItem(socialCacheKey(owner, "global")),
    storage.removeItem(socialCacheKey(owner, "confessions")),
  ]);
}
