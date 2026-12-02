import { useEffect, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { skipToken, useQuery } from "@tanstack/react-query";
import type { AcademicResults } from "@/api/types";
import { academicKey } from "@/cache/academic-cache";
import { useAcademicCache } from "@/cache/academic-cache-provider";
import { useSession } from "@/auth/use-session";
import { Text, View, useWindowDimensions } from "react-native";
import { SketchFrame } from "@/components/drawably-native";
import { SketchChip } from "@/components/sketch-components";
import { ScreenHeading } from "@/components/screen-heading";
import { HomeworkScreen } from "@/homework/homework-screen";
import { ScheduleScreen } from "@/schedule/schedule-screen";
import { ResultsScreen, type ResultSection } from "@/results/results-screen";
import { useSchedule } from "@/schedule/schedule-provider";
import { startOfDay } from "@/utils/dates";
import { colors, fonts, spacing } from "@/theme/tokens";

type StudyView = "schedule" | "results" | "homework";

export default function StudyRoute() {
  const { fontScale } = useWindowDimensions();
  const params = useLocalSearchParams<{ view?: string; section?: string; mode?: string }>();
  const [view, setView] = useState<StudyView>("schedule");
  const [resultsLoaded, setResultsLoaded] = useState(false);
  const [requestedSection, setRequestedSection] = useState<ResultSection>();
  const { selectDate } = useSchedule();
  const { owner } = useAcademicCache();
  const { sessionToken } = useSession();
  // Observe the same real result warmed above the tabs; don't issue another read.
  const { data: results } = useQuery<AcademicResults>({
    queryKey: academicKey(owner, "results", "default"),
    queryFn: skipToken,
  });

  useEffect(() => {
    if (params.view === "results") {
      setView("results");
      setResultsLoaded(true);
    }
    if (params.view === "homework") setView("homework");
    if (params.section === "study" || params.section === "courses" || params.section === "exams")
      setRequestedSection(params.section);
    if (params.mode === "today") {
      setView("schedule");
      selectDate(startOfDay(new Date()));
    }
  }, [params.mode, params.section, params.view, selectDate]);

  const note =
    view === "schedule"
      ? sessionToken
        ? "Your timetable from CampusNet"
        : "Sample timetable · CampusNet disconnected"
      : view === "homework"
        ? "Assignments from Moodle"
        : sessionToken
          ? "Results from CampusNet"
          : "Sample results · CampusNet disconnected";
  const gpa = sessionToken ? results?.completeGpa : undefined;
  return (
    <View style={styles.screen}>
      {/* iOS can resize visible text before updating its cached layout. Re-measure after Dynamic Type changes. */}
      <View key={`header-${fontScale}`} style={styles.header}>
        <ScreenHeading
          title="study"
          subtitle={note}
          action={
            gpa != null ? (
              <View accessibilityLabel={`GPA ${gpa.toFixed(2)}`} accessible style={styles.gpa}>
                <SketchFrame
                  fill={colors.marker}
                  radius={11}
                  inset={2}
                  seed={113}
                  stroke={colors.blueLine}
                  strokeWidth={1.35}
                  treatment="scribble"
                />
                <Text style={styles.gpaValue}>{gpa.toFixed(2)}</Text>
                <Text style={styles.gpaLabel}>GPA</Text>
              </View>
            ) : undefined
          }
        />
        <View style={styles.tabs}>
          <SketchChip
            active={view === "schedule"}
            label="Schedule"
            onPress={() => setView("schedule")}
            seed={127}
            style={styles.tab}
          />
          <SketchChip
            active={view === "results"}
            label="Results"
            onPress={() => {
              setResultsLoaded(true);
              setView("results");
            }}
            seed={317}
            style={styles.tab}
          />
          <SketchChip
            active={view === "homework"}
            label="Homework"
            onPress={() => setView("homework")}
            seed={347}
            style={styles.tab}
          />
        </View>
      </View>
      <View key={`schedule-${fontScale}`} style={{ flex: 1, display: view === "schedule" ? "flex" : "none" }}>
        <ScheduleScreen />
      </View>
      {resultsLoaded ? (
        <View style={{ flex: 1, display: view === "results" ? "flex" : "none" }}>
          <ResultsScreen active={view === "results"} requestedSection={requestedSection} />
        </View>
      ) : null}
      {view === "homework" ? <HomeworkScreen /> : null}
    </View>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: colors.paper },
  header: {
    flexShrink: 0,
    paddingHorizontal: spacing.screenGutter,
    paddingTop: spacing.screenTop,
    paddingBottom: 8,
    gap: spacing.sectionGap,
  },
  gpa: {
    minWidth: 58,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    alignItems: "center" as const,
    backgroundColor: colors.blueWash,
  },
  gpaValue: {
    color: colors.bluePressed,
    fontFamily: fonts.semibold,
    fontSize: 20,
    fontWeight: "600" as const,
    letterSpacing: -0.4,
  },
  gpaLabel: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    letterSpacing: 1.2,
    textTransform: "uppercase" as const,
  },
  tabs: { flexDirection: "row" as const, gap: 8 },
  tab: { flex: 1, paddingHorizontal: 6 },
};
