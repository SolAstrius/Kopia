import { useEffect, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";
import { useSession } from "@/auth/use-session";
import { campusNetApi } from "@/api/client";
import { cacheStorage } from "@/cache/cache-storage";
import { deviceToken, observePush, pushEnvironment } from "./push-client";

// Serialize account changes too: stale cleanup must finish before a new account registers.
let synchronization: Promise<unknown> = Promise.resolve();

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { sessionToken, user, isBootstrapping } = useSession();
  const queryClient = useQueryClient();
  const owner = user?.username;

  useEffect(() => {
    if (isBootstrapping || !sessionToken || !owner) return;
    let active = true;
    let queued = false;
    let rerun = false;
    let registeredToken: string | null = null;
    const key = `campusplus.push.v1.${owner}`;
    const isCurrent = () => active && AppState.currentState === "active";

    const sync = () => {
      if (!isCurrent()) return;
      if (queued) {
        rerun = true;
        return;
      }
      queued = true;
      synchronization = synchronization
        .catch(() => undefined)
        .then(async () => {
          try {
            if (!isCurrent()) return;
            const token = await deviceToken(isCurrent);
            if (!isCurrent()) return;
            if (!token) {
              // If permission was revoked in Settings, remove any old registration silently.
              const oldToken = await cacheStorage.getItem(key);
              if (!isCurrent()) return;
              if (oldToken) {
                await campusNetApi.removePush(sessionToken, oldToken);
                await cacheStorage.removeItem(key);
                registeredToken = null;
              }
              return;
            }
            if (registeredToken === token) return;
            await campusNetApi.registerPush(sessionToken, token, pushEnvironment);
            registeredToken = token;
            if (!active) {
              await campusNetApi.removePush(sessionToken, token).catch(() => undefined);
              return;
            }
            await cacheStorage.setItem(key, token);
          } catch {
            // Permission is never re-requested. Token/network registration can retry
            // silently on the next foreground event without prompting or showing a nag.
          } finally {
            queued = false;
            if (rerun) {
              rerun = false;
              sync();
            }
          }
        });
    };

    sync();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    const stop = observePush(sync, () => {
      if (active)
        void queryClient.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] === "academic" && query.queryKey[1] === owner && query.queryKey[2] === "results",
        });
    });
    return () => {
      active = false;
      appState.remove();
      stop();
    };
  }, [sessionToken, owner, isBootstrapping, queryClient]);

  return children;
}
