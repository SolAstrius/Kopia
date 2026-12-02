import { useCampusNetAvailability } from "@/api/use-campusnet-availability";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { CalendarPlus } from "@sketchyicons/react-native";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { CacheStatus } from "@/cache/cache-status";
import { useSession } from "@/auth/use-session";
import { ErrorState } from "@/components/feedback";
import { SketchFrame } from "@/components/drawably-native";
import { PaperScreen } from "@/components/paper-screen";
import { SketchCard } from "@/components/sketch-components";
import { ScheduleDatePicker } from "@/components/schedule-date-picker";
import { colors, fonts } from "@/theme/tokens";
import { useSchedule } from "@/schedule/schedule-provider";
import { ScheduleDay } from "@/schedule/schedule-views";
import { exportScheduleToCalendar, SCHEDULE_EXPORT_WEEKS } from "@/schedule/calendar-export";
import type { ScheduleEvent } from "@/api/types";
import { addDays, sameDay, startOfDay, startOfWeek } from "@/utils/dates";

function sampleSchedule(week: Date): ScheduleEvent[] {
  const rows: Array<[number, number, number, string, string, string, string]> = [
    [0, 9, 0, "General Computer Science I", "Research II Lecture Hall", "Prof. Dr. P. Baumann", "lecture"],
    [0, 14, 15, "Calculus and Linear Algebra II", "East Hall 4", "Dr. K. Mallahi-Karai", "lecture"],
    [1, 11, 15, "Algorithms and Data Structures", "Lecture Hall Research III", "Prof. Dr. H. Jaeger", "lecture"],
    [1, 16, 15, "Databases and Web Services", "ICC West Wing", "Prof. Dr. P. Baumann", "lecture"],
    [2, 9, 0, "Probability and Random Processes", "East Hall 8", "Dr. K. Mallahi-Karai", "lecture"],
    [2, 13, 0, "Programming Lab", "ICC Computer Lab 2", "T. Röhrig", "lab"],
    [2, 17, 0, "German A2.1", "Language Lab, College III", "A. Wichmann", "language"],
    [3, 8, 15, "Computer Architecture", "Lecture Hall Research I", "Prof. Dr. M. Bode", "lecture"],
    [3, 11, 15, "Algorithms · Tutorial", "Seminar Room East Hall 8", "M. Kovalenko", "tutorial"],
    [3, 15, 45, "Software Engineering", "Conference Room IRC", "Prof. Dr. J. Schönwälder", "lecture"],
    [4, 10, 15, "Software Engineering · Lab", "ICC Computer Lab 1", "Prof. Dr. J. Schönwälder", "lab"],
  ];
  return rows.map(([day, hour, minute, title, location, lecturer, kind], index) => {
    const start = addDays(week, day);
    start.setHours(hour as number, minute as number, 0, 0);
    const end = new Date(start.getTime() + (kind === "lab" ? 120 : 75) * 60_000);
    return {
      id: `sample-${index}`,
      title: title as string,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      location: location as string,
      lecturer: lecturer as string,
      kind: kind as string,
    };
  });
}

function scheduleDateLabel(value: Date): string {
  const weekday = new Intl.DateTimeFormat("en", { weekday: "long" }).format(value);
  const month = new Intl.DateTimeFormat("en", { month: "long" }).format(value);
  // The year only matters outside the current one; it also no longer fits the pill on narrow Android screens.
  const year = value.getFullYear() === new Date().getFullYear() ? "" : ` ${value.getFullYear()}`;
  return `${weekday}, ${value.getDate()} ${month}${year}`;
}

export function ScheduleScreen() {
  const { unavailable } = useCampusNetAvailability();
  const { sessionToken } = useSession();
  const { selectedDate, selectDate: setSelectedDate, query } = useSchedule();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  const exportToCalendar = async () => {
    if (!sessionToken || exporting) return;
    setExporting(true);
    try {
      const { count } = await exportScheduleToCalendar(sessionToken);
      Alert.alert(
        "Added to your calendar",
        count > 0
          ? `Synced ${count} ${count === 1 ? "class" : "classes"} for the next ${SCHEDULE_EXPORT_WEEKS} weeks. Re-export any time to refresh it.`
          : "No upcoming classes were found to export.",
      );
    } catch (error) {
      Alert.alert("Couldn't export your schedule", error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setExporting(false);
    }
  };
  const today = startOfDay(new Date());
  const from = useMemo(() => startOfWeek(selectedDate), [selectedDate]);
  const isToday = sameDay(selectedDate, today);
  const loadingSchedule = query.data === undefined && query.fetchStatus === "fetching";
  const waitingForSchedule = query.data === undefined && !loadingSchedule && !query.isError && !unavailable;

  const events = query.data ?? (sessionToken ? [] : sampleSchedule(from));

  return (
    <PaperScreen
      layout="section"
      refreshControl={
        sessionToken ? (
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.blue} />
        ) : undefined
      }
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous day"
          onPress={() => setSelectedDate((date) => addDays(date, -1))}
          style={styles.arrow}
        >
          <SketchFrame radius={13} seed={531} stroke={colors.line} strokeWidth={1.3} />
          <Text style={styles.arrowGlyph}>‹</Text>
        </Pressable>
        <View style={styles.dateCard}>
          <SketchFrame
            fill={colors.marker}
            fillOpacity={0.42}
            radius={13}
            seed={557}
            stroke={colors.line}
            strokeWidth={1.4}
            treatment="scribble"
          />
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.78}
            numberOfLines={1}
            style={{
              width: "100%",
              paddingHorizontal: 12,
              color: colors.ink,
              fontFamily: fonts.semibold,
              fontSize: 15.5,
              textAlign: "center",
            }}
          >
            {scheduleDateLabel(selectedDate)}
          </Text>
          <Text style={styles.dateHint}>{isToday ? "today · pick a date" : "pick a date"}</Text>
          {Platform.OS === "ios" ? (
            <DateTimePicker
              accentColor={colors.blue}
              display="compact"
              mode="date"
              onValueChange={(_event, date) => setSelectedDate(startOfDay(date))}
              style={[StyleSheet.absoluteFill, { opacity: 0.015 }]}
              value={selectedDate}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose schedule date"
              onPress={() => setCalendarOpen((open) => !open)}
              style={StyleSheet.absoluteFill}
            />
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next day"
          onPress={() => setSelectedDate((date) => addDays(date, 1))}
          style={styles.arrow}
        >
          <SketchFrame radius={13} seed={593} stroke={colors.line} strokeWidth={1.3} />
          <Text style={styles.arrowGlyph}>›</Text>
        </Pressable>
        {sessionToken ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Export schedule to calendar"
            disabled={exporting}
            onPress={() => void exportToCalendar()}
            style={[styles.arrow, { opacity: exporting ? 0.6 : 1 }]}
          >
            <SketchFrame radius={13} seed={601} stroke={colors.line} strokeWidth={1.3} />
            {exporting ? (
              <ActivityIndicator color={colors.bluePressed} />
            ) : (
              <CalendarPlus color={colors.bluePressed} size={20} strokeWidth={2} />
            )}
          </Pressable>
        ) : null}
      </View>
      {calendarOpen && Platform.OS === "android" ? (
        <DateTimePicker
          accentColor={colors.blue}
          display="default"
          mode="date"
          onDismiss={() => setCalendarOpen(false)}
          onValueChange={(_event, date) => {
            setSelectedDate(startOfDay(date));
            setCalendarOpen(false);
          }}
          value={selectedDate}
        />
      ) : null}
      {calendarOpen && Platform.OS === "web" ? (
        <SketchCard seed={617} style={{ marginTop: 12, paddingVertical: 8, paddingHorizontal: 0 }}>
          <ScheduleDatePicker
            value={selectedDate}
            onChange={(date) => {
              setSelectedDate(startOfDay(date));
              setCalendarOpen(false);
            }}
          />
          <Text
            selectable
            style={{ color: colors.muted, fontFamily: fonts.regular, fontSize: 12, textAlign: "center", padding: 8 }}
          >
            Choose any date, including past weeks.
          </Text>
        </SketchCard>
      ) : null}
      {sessionToken ? <CacheStatus query={query} /> : null}
      {sessionToken && loadingSchedule ? (
        <Text style={{ color: colors.muted, fontFamily: fonts.serif, fontSize: 16, paddingVertical: 12 }}>
          Loading your schedule…
        </Text>
      ) : null}
      {sessionToken && unavailable && query.data === undefined ? (
        <Text style={{ color: colors.muted, fontFamily: fonts.regular, fontSize: 13, paddingVertical: 20 }}>
          No saved schedule yet. CampusNet is temporarily unavailable.
        </Text>
      ) : null}
      {sessionToken && waitingForSchedule ? (
        <Text style={{ color: colors.muted, fontFamily: fonts.regular, fontSize: 13, paddingVertical: 20 }}>
          Open KOPIA while connected to refresh this schedule.
        </Text>
      ) : null}
      {query.isError && query.data === undefined && !unavailable ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : "Schedule could not be loaded."}
          retry={() => void query.refetch()}
        />
      ) : null}
      {!sessionToken || query.data !== undefined ? (
        <ScheduleDay events={events} selectedDate={selectedDate} start={from} onSelect={setSelectedDate} />
      ) : null}
    </PaperScreen>
  );
}

const styles = StyleSheet.create({
  arrow: {
    width: 48,
    minHeight: 54,
    backgroundColor: colors.surface,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowGlyph: { color: colors.ink, fontSize: 25, lineHeight: 27 },
  dateCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 54,
    paddingVertical: 5,
    backgroundColor: colors.surface,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  dateHint: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15, textAlign: "center" },
});
