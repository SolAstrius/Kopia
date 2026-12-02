import { Pressable, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import type { ScheduleEvent } from "@/api/types";
import { CalendarDays } from "@sketchyicons/react-native";
import { SketchFrame, SketchUnderline } from "@/components/drawably-native";
import { accents, colors, fonts } from "@/theme/tokens";
import { addDays, formatDayTitle, formatTime, sameDay } from "@/utils/dates";

function onDate(events: ScheduleEvent[], date: Date) {
  return events.filter((event) => sameDay(new Date(event.startsAt), date));
}

function classCount(count: number) {
  return count === 0 ? "No classes" : `${count} ${count === 1 ? "class" : "classes"}`;
}

const classAccents = new Map<string, (typeof accents)[keyof typeof accents]>([
  ["lab", accents.violet],
  ["tutorial", accents.green],
  ["language", accents.amber],
]);

function EventCard({ event }: { event: ScheduleEvent }) {
  const seed = Number.parseInt(event.id.slice(0, 6), 16) || 41;
  const kind = event.kind?.trim().toLowerCase() || "lecture";
  const accent = classAccents.get(kind);
  return (
    <View style={styles.eventCard}>
      <SketchFrame inset={4} radius={20} seed={seed} stroke={colors.line} strokeWidth={1.35} />
      <View style={styles.timeColumn}>
        <View style={[styles.timeBadge, { backgroundColor: accent?.background ?? colors.divider }]}>
          <SketchFrame
            fill={accent?.marker ?? colors.marker}
            fillOpacity={0.55}
            inset={2}
            radius={10}
            seed={seed + 13}
            stroke={colors.line}
            strokeWidth={1.3}
            treatment="scribble"
          />
          <Text selectable style={[styles.start, { color: accent?.ink ?? colors.bluePressed }]}>
            {formatTime(event.startsAt)}
          </Text>
          {event.endsAt ? (
            <Text selectable style={styles.end}>
              {formatTime(event.endsAt)}
            </Text>
          ) : null}
        </View>
        {kind !== "appointment" ? (
          <Text selectable style={[styles.kind, { color: accent?.ink ?? colors.muted }]}>
            {kind}
          </Text>
        ) : null}
      </View>
      <View style={styles.eventCopy}>
        <Text selectable style={styles.eventTitle}>
          {event.title}
        </Text>
        <Text selectable style={styles.location}>
          {event.location ?? "Room not listed"}
        </Text>
        {event.lecturer ? (
          <Text selectable style={styles.lecturer}>
            {event.lecturer}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function ScheduleDay({
  events,
  selectedDate,
  start,
  onSelect,
}: {
  events: ScheduleEvent[];
  selectedDate: Date;
  start: Date;
  onSelect: (date: Date) => void;
}) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const selected = onDate(events, selectedDate);
  const isToday = sameDay(selectedDate, new Date());
  return (
    <View style={styles.root}>
      <View testID="schedule-day-strip" style={styles.dayStrip}>
        {days.map((day, index) => {
          const count = onDate(events, day).length;
          const active = sameDay(day, selectedDate);
          const hasClasses = count > 0;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${formatDayTitle(day)}, ${classCount(count)}`}
              accessibilityState={{ selected: active }}
              key={day.toISOString()}
              onPress={() => onSelect(day)}
              style={[styles.day, active && styles.selectedDay]}
            >
              <SketchFrame
                fill={colors.marker}
                fillOpacity={0.24}
                inset={2}
                radius={11}
                seed={index * 53 + 17}
                stroke={active ? colors.bluePressed : colors.line}
                strokeWidth={active ? 1.5 : 1.15}
                treatment={active ? "scribble" : "outline"}
              />
              <Text maxFontSizeMultiplier={1.3} style={[styles.weekday, active && styles.selectedText]}>
                {new Intl.DateTimeFormat("en", { weekday: "short" }).format(day).toUpperCase()}
              </Text>
              <Text style={[styles.date, active && styles.selectedText]}>{day.getDate()}</Text>
              <Text
                maxFontSizeMultiplier={1.3}
                style={[styles.dots, hasClasses && styles.classDots, active && styles.selectedText]}
              >
                {hasClasses ? "•".repeat(Math.min(count, 3)) : "–"}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.sectionTop}>
        <View style={styles.dayHeading}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {isToday ? "Today" : new Intl.DateTimeFormat("en", { weekday: "long" }).format(selectedDate)}
          </Text>
          <SketchUnderline seed={439} color={colors.blueLine} style={styles.dayUnderline} />
        </View>
        <Text style={styles.eventCount}>{classCount(selected.length)}</Text>
      </View>
      <Animated.View key={selectedDate.toDateString()} entering={FadeIn.duration(140)} style={styles.events}>
        {selected.length ? (
          selected.map((event) => <EventCard key={event.id} event={event} />)
        ) : (
          <View style={styles.emptyCard}>
            <SketchFrame inset={4} radius={20} seed={419} stroke={colors.line} strokeWidth={1.25} />
            <CalendarDays color={colors.bluePressed} size={24} />
            <Text selectable style={styles.emptyTitle}>
              Nothing scheduled.
            </Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = {
  root: { gap: 12 },
  dayStrip: { flexDirection: "row" as const, gap: 5 },
  day: {
    flex: 1,
    minWidth: 0,
    minHeight: 64,
    paddingVertical: 5,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 2,
    borderRadius: 12,
    backgroundColor: colors.surface,
    position: "relative" as const,
  },
  selectedDay: { backgroundColor: colors.bluePressed },
  selectedText: { color: colors.surface },
  weekday: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 0.25 },
  date: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, fontWeight: "600" as const },
  dots: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
  classDots: { color: colors.bluePressed },
  sectionTop: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  dayHeading: { flexShrink: 1 },
  dayUnderline: { marginTop: -2 },
  sectionTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  eventCount: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right" as const,
  },
  events: { gap: 12 },
  eventCard: {
    paddingHorizontal: 18,
    paddingVertical: 15,
    flexDirection: "row" as const,
    alignItems: "flex-start" as const,
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  timeColumn: { minWidth: 62, flexShrink: 0, alignItems: "flex-start" as const, gap: 6 },
  timeBadge: {
    minWidth: 62,
    minHeight: 50,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 12,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 1,
    position: "relative" as const,
  },
  start: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
    fontWeight: "600" as const,
    fontVariant: ["tabular-nums"] as Array<"tabular-nums">,
  },
  end: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    fontVariant: ["tabular-nums"] as Array<"tabular-nums">,
  },
  kind: { fontFamily: fonts.regular, fontSize: 11, letterSpacing: 0.8, textTransform: "uppercase" as const },
  eventCopy: { flex: 1, minWidth: 0, gap: 4 },
  eventTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  location: { color: colors.metaOnMarker, fontFamily: fonts.medium, fontSize: 15, fontWeight: "500" as const },
  lecturer: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15.5, lineHeight: 20 },
  emptyCard: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingHorizontal: 18,
    paddingVertical: 20,
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  emptyTitle: { flexShrink: 1, color: colors.ink, fontFamily: fonts.serif, fontSize: 19 },
};
