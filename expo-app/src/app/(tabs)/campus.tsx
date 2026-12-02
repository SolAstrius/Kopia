import { useRouter } from "expo-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bus, CalendarRange, PartyPopper, Utensils } from "@sketchyicons/react-native";
import { Pressable, Text, View } from "react-native";
import { campusNetApi } from "@/api/client";
import { campusResources, type CampusResourceId } from "@/campus/resources";
import { transitDue, upcomingTransit } from "@/campus/transit-model";
import { SketchFrame } from "@/components/drawably-native";
import { PaperScreen } from "@/components/paper-screen";
import { ScreenHeading } from "@/components/screen-heading";
import { accents, colors, fonts } from "@/theme/tokens";

const resourceArt = {
  calendar: { Icon: CalendarRange, ...accents.blue },
  transport: { Icon: Bus, ...accents.green },
  events: { Icon: PartyPopper, ...accents.violet },
  food: { Icon: Utensils, ...accents.amber },
} as const;

export default function CampusRoute() {
  const router = useRouter();
  const transitQuery = useQuery({
    queryKey: ["transit", "all"],
    queryFn: async () => (await campusNetApi.transit()).data,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const nextBus = useMemo(
    () => upcomingTransit(transitQuery.data?.departures ?? [], "Bus")[0],
    [transitQuery.data?.departures],
  );
  return (
    <PaperScreen layout="tab">
      <ScreenHeading title="campus" />
      {campusResources.map((resource, index) => (
        <ResourceCard
          key={resource.id}
          id={resource.id}
          title={resource.title}
          detail={resource.detail}
          live={resource.id === "transport" && nextBus ? `Bus ${nextBus.line} · ${transitDue(nextBus)}` : undefined}
          onPress={() => router.push({ pathname: "/campus-resource", params: { id: resource.id } })}
          seed={811 + index * 43}
        />
      ))}
    </PaperScreen>
  );
}

function ResourceCard({
  id,
  title,
  detail,
  live,
  onPress,
  seed,
}: {
  id: CampusResourceId;
  title: string;
  detail: string;
  live?: string;
  onPress: () => void;
  seed: number;
}) {
  const { Icon, background, ink, marker } = resourceArt[id];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, live].filter(Boolean).join(". ")}
      onPress={onPress}
      style={styles.card}
    >
      <SketchFrame inset={4} radius={20} seed={seed} stroke={colors.line} strokeWidth={1.25} />
      <View aria-hidden style={[styles.art, { backgroundColor: background }]}>
        <SketchFrame
          inset={2}
          radius={12}
          seed={seed + 13}
          fill={marker}
          stroke={ink}
          strokeWidth={1.2}
          treatment="scribble"
        />
        <Icon size={23} color={ink} strokeWidth={1.9} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardDetail}>{detail}</Text>
        {live ? <Text style={styles.live}>{live}</Text> : null}
      </View>
      <Text aria-hidden style={styles.chevron}>
        ›
      </Text>
    </Pressable>
  );
}

const styles = {
  card: {
    minHeight: 76,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  },
  art: { width: 42, height: 42, borderRadius: 14, alignItems: "center" as const, justifyContent: "center" as const },
  copy: { flex: 1, minWidth: 0, flexDirection: "column" as const, gap: 3 },
  cardTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
    letterSpacing: -0.2,
  },
  cardDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 },
  live: { color: colors.bluePressed, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  chevron: { color: colors.muted, fontSize: 24 },
};
