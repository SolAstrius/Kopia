import { createContext, use, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/use-session";
import { cacheSnapshot } from "@/cache/academic-cache";
import { academicCache } from "@/cache/cache-store";

const CacheContext = createContext({ ready: false, owner: "", storageError: false });
export function AcademicCacheProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const { user, sessionToken } = useSession();
  const owner = sessionToken ? (user?.username ?? "") : "";
  const [restoredOwner, setRestoredOwner] = useState<string | null>(null);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    const lease = academicCache.lease(owner);
    let unsubscribe = () => {};
    void (async () => {
      try {
        const entries = await academicCache.read(owner);
        if (!active || lease !== academicCache.lease(owner)) return;
        for (const entry of entries) {
          const current = client.getQueryState(entry.key);
          if (!current || current.dataUpdatedAt < entry.updatedAt) {
            client.setQueryData(entry.key, entry.data, { updatedAt: entry.updatedAt });
            // Even a recently saved snapshot must refresh after a cold start.
            void client.invalidateQueries({ queryKey: entry.key, exact: true, refetchType: "none" });
          }
        }
        setStorageError(false);
      } catch {
        if (active) setStorageError(true);
      }
      if (!active || lease !== academicCache.lease(owner)) return;
      setRestoredOwner(owner);
      unsubscribe = client.getQueryCache().subscribe((event) => {
        if (
          event.type !== "updated" ||
          event.action.type !== "success" ||
          event.query.queryKey[0] !== "academic" ||
          event.query.queryKey[1] !== owner
        )
          return;
        void academicCache.write(owner, lease, cacheSnapshot(client, owner)).catch(() => {
          if (active) setStorageError(true);
        });
      });
    })();
    return () => {
      active = false;
      unsubscribe();
      setRestoredOwner(null);
    };
  }, [client, owner]);
  return (
    <CacheContext.Provider value={{ ready: Boolean(owner) && restoredOwner === owner, owner, storageError }}>
      {children}
    </CacheContext.Provider>
  );
}
export function useAcademicCache() {
  return use(CacheContext);
}
