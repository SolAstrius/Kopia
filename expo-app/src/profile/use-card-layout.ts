import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { cacheStorage } from "@/cache/cache-storage";
import { fetchCampusCardLayout } from "@/secanda/client";
import type { CampusCardLayout, SecandaSession } from "@/secanda/types";

export function useCardLayout(
  session: SecandaSession | null,
  cardId: string | undefined,
  visible: boolean,
  revision = 0,
): { layout: CampusCardLayout; busy: boolean; error: string | null; refresh: () => void } {
  const storageKey = session && cardId ? `kopia.card-layout.v4.${session.user.id}.${cardId}` : null;
  const key = storageKey ? `${storageKey}.${revision}` : null;
  const [state, setState] = useState<{
    key: string | null;
    layout: CampusCardLayout;
    busy: boolean;
    error: string | null;
  }>({ key: null, layout: {}, busy: false, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!visible || !session || !cardId || !key || !storageKey) return;
    let active = true;
    const controller = new AbortController();
    let saved: CampusCardLayout = {};
    setState((old) => ({ key, layout: old.key === key ? old.layout : {}, busy: true, error: null }));
    void (async () => {
      try {
        const raw = await cacheStorage.getItem(storageKey);
        const parsed = JSON.parse(raw ?? "{}") as CampusCardLayout;
        for (const face of ["front", "back", "logo"] as const) {
          const image = parsed[face];
          if (
            image?.uri?.startsWith("data:image/png;base64,") &&
            image.width > 0 &&
            image.height > 0 &&
            image.updatedAt > 0
          )
            saved[face] = image;
        }
        if (active) setState({ key, layout: saved, busy: true, error: null });
      } catch {
        /* An unreadable cache must not prevent a fresh download. */
      }
      if (!active) return;
      try {
        const fresh = await fetchCampusCardLayout(session, cardId, controller.signal);
        if (!active) return;
        saved = { ...saved, ...fresh };
        setState({ key, layout: saved, busy: false, error: null });
        await cacheStorage.setItem(storageKey, JSON.stringify(saved));
      } catch (error) {
        if (active)
          setState({
            key,
            layout: saved,
            busy: false,
            error: error instanceof Error ? error.message : "Card could not be refreshed.",
          });
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [key, storageKey, session, cardId, visible, attempt]);
  useEffect(() => {
    if (!visible) return;
    const listener = AppState.addEventListener("change", (value) => {
      if (value === "active") setAttempt((x) => x + 1);
    });
    return () => listener.remove();
  }, [visible]);
  return {
    ...(state.key === key ? state : { layout: {}, busy: false, error: null }),
    refresh: () => setAttempt((x) => x + 1),
  };
}
