import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppState, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "@/auth/use-session";
import { campusNetApi } from "@/api/client";
import { campusNetAvailability } from "@/api/campusnet-availability";
import { useCampusNetAvailability } from "@/api/use-campusnet-availability";
import { colors, fonts } from "@/theme/tokens";

// Keep an explicit dismissal while the root UI remounts during navigation.
// A later outage has a different `since` value and is shown normally.
let dismissedOutageSince = 0;

export function CampusNetOutageBanner() {
  const { sessionToken, user } = useSession();
  const status = useCampusNetAvailability();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const [dismissed, setDismissed] = useState(dismissedOutageSince);
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const retry = useCallback(async () => {
    if (!sessionToken || pending.current || AppState.currentState !== "active") return;
    const controller = new AbortController();
    pending.current = controller;
    setChecking(true);
    try {
      await campusNetApi.me(sessionToken, true, controller.signal);
      if (!controller.signal.aborted)
        await client.invalidateQueries({
          predicate: (q) => q.queryKey[0] === "academic" && q.queryKey[1] === user?.username,
        });
    } catch {
      /* Keep the banner and saved data; no retry spinner or login prompt. */
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setChecking(false);
      }
    }
  }, [client, sessionToken, user?.username]);
  useEffect(() => {
    if (!sessionToken || !status.unavailable) return;
    const check = () => {
      if (Date.now() >= campusNetAvailability.snapshot().retryAt) void retry();
    };
    const timer = setInterval(check, 60_000);
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [retry, sessionToken, status.unavailable]);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [sessionToken],
  );
  if (!sessionToken || !status.unavailable || dismissed === status.since) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", bottom: insets.bottom + 98, left: 14, right: 14, zIndex: 100 }}
    >
      <View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={{
          backgroundColor: colors.ink,
          borderRadius: 16,
          paddingLeft: 16,
          paddingRight: 8,
          paddingVertical: 12,
          flexDirection: "row",
          gap: 10,
          alignItems: "center",
          boxShadow: "0 4px 18px rgba(16,30,56,0.18)",
        }}
      >
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: "white" }}>CampusNet unavailable</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11, color: colors.marker }}>
            Saved data is still available.
          </Text>
        </View>
        <Pressable
          onPress={() => void retry()}
          disabled={checking}
          accessibilityRole="button"
          style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 6 }}
        >
          <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.marker }}>
            {checking ? "Checking…" : "Retry"}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            dismissedOutageSince = status.since;
            setDismissed(status.since);
          }}
          accessibilityRole="button"
          accessibilityLabel="Dismiss CampusNet status"
          style={{ minHeight: 44, minWidth: 32, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 22, color: "white" }}>×</Text>
        </Pressable>
      </View>
    </View>
  );
}
