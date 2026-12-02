import { useCampusNetAvailability } from "@/api/use-campusnet-availability";
import { Pressable, Text, View } from "react-native";
import type { UseQueryResult } from "@tanstack/react-query";
import { useAcademicCache } from "@/cache/academic-cache-provider";
import { colors, fonts } from "@/theme/tokens";

export function CacheStatus({
  query,
}: {
  query: Pick<UseQueryResult, "data" | "dataUpdatedAt" | "isFetching" | "isError" | "fetchStatus" | "refetch">;
}) {
  const { unavailable } = useCampusNetAvailability();
  const { storageError } = useAcademicCache();
  if (query.data === undefined || !query.dataUpdatedAt) return null;
  const updating = query.isFetching && !unavailable;
  const offline = query.fetchStatus === "paused";
  const stale = unavailable || updating || query.isError || offline;
  if (!stale && !storageError) return null;
  const status = unavailable
    ? "Showing saved data. CampusNet is taking longer than usual."
    : offline
      ? "Showing saved data while you’re offline."
      : query.isError
        ? "Showing saved data. Pull to try again."
        : updating
          ? "Checking for updates…"
          : "This copy may not be available offline.";
  return (
    <View style={{ marginVertical: 9, flexDirection: "row", gap: 10, alignItems: "center" }}>
      <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: colors.blue }} />
      <Text
        selectable
        accessibilityLiveRegion="polite"
        style={{ flex: 1, color: colors.metaOnMarker, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 15 }}
      >
        {status}
        {storageError && stale ? " This copy may not be available offline." : ""}
      </Text>
      {query.isError && !updating && !unavailable ? (
        <Pressable accessibilityRole="button" onPress={() => void query.refetch()} hitSlop={12}>
          <Text style={{ color: colors.blue, fontFamily: fonts.medium, fontSize: 11 }}>Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
