import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppState, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { campusNetApi } from "@/api/client";
import type { DiningVenue } from "@/api/types";
import { diningSections, selectedDiningDay } from "@/campus/home-menu";
import { DetailScreen } from "@/components/detail-screen";
import { DrawnButton } from "@/components/drawn-button";
import { SketchFrame } from "@/components/drawably-native";
import { EmptyState, ErrorState, LoadingState } from "@/components/feedback";
import { SketchChip } from "@/components/sketch-components";
import { colors, fonts, spacing } from "@/theme/tokens";

const OFFICIAL_MENU = "https://wonderl.ink/@scolarest";

function cleanCategory(value: string) {
  return value
    .replace(/^LUNCH\s*(\d*)$/u, (_match, number) => `Lunch${number && number !== "1" ? ` · Main ${number}` : ""}`)
    .replace(/^DINNER\s*(\d*)$/u, (_match, number) => `Dinner${number && number !== "1" ? ` · Main ${number}` : ""}`)
    .replace(/^VEGGIE LUNCH$/u, "Vegetarian")
    .replace(/^GREEN HUB$/u, "Green Hub")
    .replace(/^SOUP$/u, "Soup");
}

function dateLabel(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
}

function VenueSegment({
  venues,
  selected,
  onChange,
}: {
  venues: DiningVenue[];
  selected?: string;
  onChange: (id: string) => void;
}) {
  return (
    <View style={styles.venueSegment}>
      {venues.map((venue, index) => (
        <SketchChip
          key={venue.id}
          label={venue.name}
          active={venue.id === selected}
          onPress={() => onChange(venue.id)}
          seed={2231 + index * 31}
          style={styles.venueOption}
        />
      ))}
    </View>
  );
}

export function FoodScreen({ onBack, initialVenue }: { onBack: () => void; initialVenue?: string }) {
  const query = useQuery({
    queryKey: ["dining"],
    queryFn: async () => (await campusNetApi.dining()).data,
    staleTime: 10 * 60_000,
  });
  const [venueId, setVenueId] = useState<string>();
  const [dayDate, setDayDate] = useState<string>();
  const [now, setNow] = useState(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const daysScroll = useRef<ScrollView>(null);
  const dayPositions = useRef<Record<string, { x: number; width: number }>>({});
  const [daysWidth, setDaysWidth] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(new Date());
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);
  const venue =
    query.data?.venues.find((item) =>
      venueId ? item.id === venueId : initialVenue && item.name.startsWith(initialVenue),
    ) ?? query.data?.venues[0];
  const upcomingDay = selectedDiningDay(venue, undefined, now);
  const day = dayDate ? selectedDiningDay(venue, dayDate, now) : upcomingDay;
  const lastPublished = venue?.days.at(-1);
  const selectedDayDate = day?.date;
  const menuSections = useMemo(() => (venue && day ? diningSections(venue, day) : []), [day, venue]);
  useEffect(() => {
    const position = selectedDayDate && dayPositions.current[selectedDayDate];
    if (position && daysWidth) {
      daysScroll.current?.scrollTo({ x: Math.max(0, position.x + position.width / 2 - daysWidth / 2), animated: true });
    }
  }, [selectedDayDate, daysWidth, venue?.id]);

  return (
    <DetailScreen
      title="food"
      onBack={onBack}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void query.refetch().finally(() => setRefreshing(false));
          }}
          tintColor={colors.blue}
        />
      }
    >
      {query.isPending ? <LoadingState label="Loading menus…" /> : null}
      {query.isError && !query.data ? (
        <ErrorState message="The menu could not be loaded." retry={() => void query.refetch()} />
      ) : null}
      {query.data?.venues.length ? (
        <VenueSegment
          venues={query.data.venues}
          selected={venue?.id}
          onChange={(id) => {
            dayPositions.current = {};
            setVenueId(id);
            setDayDate(undefined);
          }}
        />
      ) : null}

      {venue?.openingHours.length ? (
        <View style={styles.hoursCard}>
          <Text style={styles.eyebrow}>Opening hours</Text>
          {venue.openingHours.map((line) => (
            <Text key={line} style={styles.hoursLine}>
              {line}
            </Text>
          ))}
        </View>
      ) : null}

      {query.data && !day ? (
        <View style={styles.hoursCard}>
          <Text style={styles.noticeTitle}>No upcoming menu published</Text>
          {lastPublished ? (
            <Text style={styles.hoursLine}>Latest available menu ends {dateLabel(lastPublished.date)}.</Text>
          ) : null}
          {lastPublished ? (
            <DrawnButton
              variant="outline"
              label="View last published menu"
              onPress={() => setDayDate(lastPublished.date)}
            />
          ) : null}
        </View>
      ) : null}

      {day ? (
        <ScrollView
          ref={daysScroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.days}
          onLayout={(event) => setDaysWidth(event.nativeEvent.layout.width)}
        >
          {venue?.days.map((item, index) => (
            <View
              key={item.date}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                dayPositions.current[item.date] = { x, width };
                if (item.date === selectedDayDate && daysWidth) {
                  daysScroll.current?.scrollTo({ x: Math.max(0, x + width / 2 - daysWidth / 2), animated: true });
                }
              }}
            >
              <SketchChip
                active={day?.date === item.date}
                label={`${item.label.slice(0, 3)} ${Number(item.date.slice(-2))}`}
                onPress={() => setDayDate(item.date)}
                seed={2273 + index * 29}
                style={{ paddingHorizontal: 14 }}
              />
            </View>
          ))}
        </ScrollView>
      ) : null}

      {day ? (
        <View style={styles.dayTop}>
          <Text style={styles.eyebrow}>{dateLabel(day.date)}</Text>
          {!upcomingDay || day.date < upcomingDay.date ? <Text style={styles.footer}>Past menu</Text> : null}
        </View>
      ) : null}

      {day && !day.meals.length ? <EmptyState title="No menu listed" detail="Try another day." /> : null}
      {menuSections.map((section, sectionIndex) => (
        <View key={section.label} style={styles.menuCard}>
          <SketchFrame
            fill={colors.surface}
            inset={4}
            radius={20}
            seed={2321 + sectionIndex * 43}
            stroke={sectionIndex === 0 ? colors.blue : colors.line}
            strokeWidth={sectionIndex === 0 ? 1.3 : 1.15}
          />
          <View style={styles.menuHead}>
            <Text style={styles.eyebrow}>{section.label}</Text>
            {section.hours ? <Text style={styles.sectionHours}>{section.hours}</Text> : null}
          </View>
          {section.meals.map((meal, index) => {
            const [title, ...detail] = meal.name.split(" · ");
            return (
              <View key={`${meal.category}-${index}`} style={styles.meal}>
                <View style={styles.mealCopy}>
                  <Text style={styles.mealTitle}>{title}</Text>
                  {detail.length ? <Text style={styles.mealDetail}>{detail.join(" · ")}</Text> : null}
                  {cleanCategory(meal.category).toLowerCase() !== section.label.toLowerCase() ? (
                    <Text style={styles.mealTag}>{cleanCategory(meal.category)}</Text>
                  ) : null}
                </View>
                {meal.price ? <Text style={styles.price}>{meal.price}</Text> : null}
              </View>
            );
          })}
        </View>
      ))}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(OFFICIAL_MENU)} style={styles.sourceLink}>
        <Text style={styles.sourceLabel}>Open official Scolarest menu ↗</Text>
      </Pressable>
    </DetailScreen>
  );
}

const styles = {
  venueSegment: { flexDirection: "row" as const, gap: 8 },
  venueOption: { flex: 1, paddingHorizontal: 8 },
  hoursCard: { backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 13, gap: 6 },
  hoursLine: { color: colors.ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  noticeTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 21 },
  days: { minHeight: 46, alignItems: "center" as const, gap: 6, paddingRight: 20 },
  dayTop: { paddingHorizontal: 4, paddingVertical: 2, gap: 3 },
  eyebrow: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    letterSpacing: 1.3,
    textTransform: "uppercase" as const,
  },
  sectionHours: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  menuCard: {
    paddingHorizontal: 18,
    paddingVertical: 2,
    borderRadius: 23,
    backgroundColor: colors.surface,
    position: "relative" as const,
  },
  menuHead: {
    paddingTop: 14,
    paddingBottom: 10,
    flexDirection: "row" as const,
    alignItems: "baseline" as const,
    justifyContent: "space-between" as const,
    gap: 12,
  },
  meal: { paddingVertical: 13, borderTopWidth: 1, borderTopColor: "#EDF1F9", flexDirection: "row" as const, gap: 14 },
  mealCopy: { flex: 1, minWidth: 0, gap: 3 },
  mealTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16.5,
    fontWeight: "600" as const,
    letterSpacing: -0.2,
    lineHeight: 21,
  },
  mealDetail: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15.5, lineHeight: 21 },
  mealTag: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
    letterSpacing: 0.9,
    textTransform: "uppercase" as const,
  },
  price: { flexShrink: 0, color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, fontWeight: "600" as const },
  footer: {
    paddingHorizontal: 4,
    paddingVertical: 2,
    color: colors.metaOnMarker,
    fontFamily: fonts.serif,
    fontSize: 15.5,
    lineHeight: 20,
  },
  sourceLink: { minHeight: spacing.touchTarget, justifyContent: "center" as const },
  sourceLabel: { color: colors.blue, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
};
