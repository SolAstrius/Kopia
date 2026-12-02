import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshControl, Text, View } from "react-native";
import { campusNetApi } from "@/api/client";
import type { TransitDeparture } from "@/api/types";
import { DetailScreen } from "@/components/detail-screen";
import { SketchFrame } from "@/components/drawably-native";
import { SketchChip } from "@/components/sketch-components";
import { EmptyState, ErrorState, LoadingState } from "@/components/feedback";
import {
  actualTransitDate,
  transitDirections,
  transitDisplayDestination,
  transitDue,
  upcomingTransit,
  type TransitDirection,
  type TransitMode,
} from "@/campus/transit-model";
import { colors, fonts } from "@/theme/tokens";

function time(item: TransitDeparture) {
  return actualTransitDate(item).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Berlin",
  });
}

function status(item: TransitDeparture) {
  if (item.cancelled) return "cancelled";
  if (item.delayMinutes) return `${item.delayMinutes > 0 ? "+" : ""}${item.delayMinutes} min`;
  return item.realtime ? "on time · live" : "on time";
}

function Segment<T extends string>({
  labels,
  value,
  onChange,
  stretch,
}: {
  labels: readonly T[];
  value?: T;
  onChange: (label: T) => void;
  stretch?: boolean;
}) {
  return (
    <View style={styles.segment}>
      {labels.map((label, index) => (
        <SketchChip
          key={label}
          label={label}
          active={label === value}
          onPress={() => onChange(label)}
          seed={1931 + index * 29}
          style={stretch && styles.segmentItem}
        />
      ))}
    </View>
  );
}

export function TransportScreen({ onBack }: { onBack: () => void }) {
  const [mode, setMode] = useState<TransitMode>("Bus");
  const [direction, setDirection] = useState<TransitDirection>();
  const query = useQuery({
    queryKey: ["transit", "all"],
    queryFn: async () => (await campusNetApi.transit()).data,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const modeRows = useMemo(
    () =>
      (query.data?.departures ?? []).filter((item) => (mode === "Bus" ? item.kind === "bus" : item.kind === "train")),
    [mode, query.data?.departures],
  );
  const availableRows = useMemo(
    () => upcomingTransit(modeRows, mode).filter((item) => !item.cancelled),
    [mode, modeRows],
  );
  const directions = useMemo<TransitDirection[]>(() => transitDirections(mode, availableRows), [mode, availableRows]);
  const selectedDirection = direction && directions.includes(direction) ? direction : directions[0];
  const departures = useMemo(
    () => upcomingTransit(availableRows, mode, selectedDirection),
    [mode, availableRows, selectedDirection],
  );
  const next = departures[0];
  const followingDepartures = departures.slice(1, 5);
  const stop = next?.stopName ?? (mode === "Bus" ? "Taunusstraße" : "Schönebeck");
  const walk = mode === "Bus" ? "4 min walk" : "9 min walk";

  return (
    <DetailScreen
      title="transport"
      onBack={onBack}
      refreshControl={
        <RefreshControl
          refreshing={query.isRefetching}
          onRefresh={() => void query.refetch()}
          tintColor={colors.blue}
        />
      }
    >
      <View style={styles.modeRow}>
        <Segment
          labels={["Bus", "Train"]}
          value={mode}
          onChange={(label) => {
            setMode(label);
            setDirection(undefined);
          }}
        />
        <Text style={styles.walk}>
          {stop} · {walk}
        </Text>
      </View>

      {directions.length ? (
        <Segment labels={directions} value={selectedDirection} onChange={setDirection} stretch />
      ) : null}

      {query.isPending ? <LoadingState label="Loading live departures…" /> : null}
      {query.isError ? (
        <ErrorState message="Live VBN departures could not be loaded." retry={() => void query.refetch()} />
      ) : null}
      {query.data && !next ? <EmptyState title="No departures" detail="Try another direction." /> : null}

      {next ? (
        <View style={styles.nextCard}>
          <SketchFrame fill={colors.surface} inset={4} radius={20} seed={2011} stroke={colors.blue} strokeWidth={1.4} />
          <View style={styles.nextCopy}>
            <Text style={styles.nextTitle}>
              {next.line} · {transitDisplayDestination(next)}
            </Text>
            <Text style={styles.meta}>
              {[
                next.platform ? `platform ${next.platform}` : undefined,
                next.kind === "train" ? "live rail departure" : "live bus departure",
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
          <View style={styles.nextTime}>
            <Text style={styles.nextDue}>{transitDue(next)}</Text>
            <Text style={styles.clock}>{time(next)}</Text>
          </View>
        </View>
      ) : null}

      {followingDepartures.length ? (
        <View style={styles.departureCard}>
          <SketchFrame fill={colors.surface} inset={4} radius={20} seed={2053} stroke={colors.line} strokeWidth={1.2} />
          {followingDepartures.map((item) => (
            <View key={item.id} style={styles.departure}>
              <Text style={styles.departureTime}>{time(item)}</Text>
              <Text style={styles.departureLine}>{item.line}</Text>
              <Text style={[styles.meta, item.delayMinutes > 0 || item.cancelled ? styles.delayed : null]}>
                {status(item)}
              </Text>
              <Text style={styles.departureDue}>{transitDue(item)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {query.data ? (
        <Text style={styles.updated}>
          updated{" "}
          {new Date(query.data.fetchedAt).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Europe/Berlin",
          })}
        </Text>
      ) : null}
    </DetailScreen>
  );
}

const styles = {
  modeRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 12,
    paddingHorizontal: 4,
  },
  walk: {
    flex: 1,
    minWidth: 0,
    color: colors.metaOnMarker,
    fontFamily: fonts.serif,
    fontSize: 15.5,
    lineHeight: 20,
    textAlign: "right" as const,
  },
  segment: { flexDirection: "row" as const, gap: 8 },
  segmentItem: { flex: 1, paddingHorizontal: 8 },
  nextCard: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 14,
    borderRadius: 23,
    backgroundColor: colors.surface,
    position: "relative" as const,
  },
  nextCopy: { flex: 1, minWidth: 0, gap: 2 },
  nextTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
    letterSpacing: -0.2,
    lineHeight: 22,
  },
  meta: { flex: 1, color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15.5, lineHeight: 20 },
  nextTime: { flexShrink: 0, alignItems: "flex-end" as const },
  nextDue: {
    color: colors.blue,
    fontFamily: fonts.semibold,
    fontSize: 34,
    fontWeight: "600" as const,
    letterSpacing: -1.4,
    lineHeight: 34,
  },
  clock: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5 },
  departureCard: {
    paddingHorizontal: 18,
    paddingVertical: 2,
    borderRadius: 23,
    backgroundColor: colors.surface,
    position: "relative" as const,
  },
  departure: {
    minHeight: 54,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#EDF1F9",
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 14,
  },
  departureTime: {
    width: 58,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
    letterSpacing: -0.3,
  },
  departureLine: {
    flexShrink: 0,
    color: colors.muted,
    fontFamily: fonts.semibold,
    fontSize: 13,
    fontWeight: "600" as const,
  },
  departureDue: {
    flexShrink: 0,
    color: colors.blue,
    fontFamily: fonts.semibold,
    fontSize: 16,
    fontWeight: "600" as const,
  },
  delayed: { color: "#C2410C" },
  updated: {
    paddingHorizontal: 4,
    color: colors.metaOnMarker,
    fontFamily: fonts.serif,
    fontSize: 15.5,
    lineHeight: 20,
  },
};
