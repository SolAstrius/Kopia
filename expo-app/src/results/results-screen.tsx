import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pressable, RefreshControl, Text, View } from "react-native";
import { useCampusNetAvailability } from "@/api/use-campusnet-availability";
import { isCampusNetUnavailable } from "@/api/campusnet-availability";
import { ApiError, campusNetApi } from "@/api/client";
import type { AcademicResults, CourseResult, ExamResult, StudyResult } from "@/api/types";
import { useSession } from "@/auth/use-session";
import { academicKey } from "@/cache/academic-cache";
import { useAcademicCache } from "@/cache/academic-cache-provider";
import { CacheStatus } from "@/cache/cache-status";
import { SketchFrame } from "@/components/drawably-native";
import { EmptyState, ErrorState } from "@/components/feedback";
import { PaperScreen } from "@/components/paper-screen";
import { SketchChip } from "@/components/sketch-components";
import { latestSemesterId, studySections } from "@/results/result-model";
import { colors, fonts } from "@/theme/tokens";

export type ResultSection = "study" | "courses" | "exams";

const demo: AcademicResults = {
  completeGpa: 2.13,
  majorGpa: 1.97,
  totalCredits: 87,
  requiredCredits: 180,
  results: [],
  studyResults: [
    { id: "g1", title: "Mandatory modules", kind: "group" },
    { id: "s1", title: "General Computer Science I", grade: "1.7", credits: 7.5 },
    { id: "s2", title: "General Computer Science II", grade: "2.0", credits: 7.5 },
    { id: "s3", title: "Algorithms and Data Structures", grade: "2.3", credits: 7.5 },
    { id: "s4", title: "Computer Architecture", grade: "2.7", credits: 5 },
    { id: "g2", title: "CHOICE modules", kind: "group" },
    { id: "s5", title: "Calculus and Linear Algebra II", grade: "2.7", credits: 7.5 },
  ],
  courseResults: [
    {
      id: "c1",
      code: "CO-562-A",
      title: "General Computer Science I",
      finalGrade: "1.7",
      credits: 7.5,
      status: "completed",
      semesterId: "fall-2026",
      semester: "Fall semester 2026",
    },
    {
      id: "c2",
      code: "CO-541-A",
      title: "Algorithms and Data Structures",
      finalGrade: "2.3",
      credits: 7.5,
      status: "completed",
      semesterId: "fall-2026",
      semester: "Fall semester 2026",
    },
    {
      id: "c3",
      code: "CO-526",
      title: "Computer Architecture",
      finalGrade: "2.7",
      credits: 5,
      status: "completed",
      semesterId: "fall-2026",
      semester: "Fall semester 2026",
    },
    {
      id: "c4",
      code: "LAN-GER-A2",
      title: "German A2.1",
      finalGrade: "Pass",
      credits: 2.5,
      status: "completed",
      semesterId: "fall-2026",
      semester: "Fall semester 2026",
    },
  ],
  examResults: [
    {
      id: "e1",
      title: "General Computer Science I",
      code: "CO-562-A",
      date: "2025-12-16",
      result: "82 / 100",
      grade: "1.7",
      semesterId: "fall-2026",
      semester: "Fall semester 2026",
    },
    {
      id: "e2",
      title: "Algorithms and Data Structures",
      code: "CO-541-A",
      date: "2025-12-18",
      result: "74 / 100",
      grade: "2.3",
      semesterId: "fall-2026",
      semester: "Fall semester 2026",
    },
  ],
  semesters: [{ id: "fall-2026", label: "Fall semester 2026", gpa: 2.13 }],
};

export function ResultsScreen({ active, requestedSection }: { active: boolean; requestedSection?: ResultSection }) {
  const { unavailable } = useCampusNetAvailability();
  const { sessionToken, isBootstrapping, rotateSession, signOut } = useSession();
  const { owner, ready } = useAcademicCache();
  const [section, setSection] = useState<ResultSection>("study");
  const [studyId, setStudyId] = useState<string>();
  const [semesterIds, setSemesterIds] = useState<{ courses?: string; exams?: string }>({});
  const [refreshing, setRefreshing] = useState(false);
  const query = useQuery({
    queryKey: academicKey(owner, "results", studyId ?? "default"),
    enabled: Boolean(sessionToken) && !isBootstrapping && ready && active,
    queryFn: async ({ signal }) => {
      const envelope = await campusNetApi.results(sessionToken!, studyId, signal);
      if (signal.aborted) throw new Error("Results request cancelled.");
      await rotateSession(envelope.sessionToken);
      return envelope.data;
    },
    staleTime: 5 * 60_000,
    gcTime: 24 * 60 * 60_000,
    refetchOnMount: "always",
    retry: (attempt, error) =>
      !(error instanceof ApiError && error.status === 401) && !isCampusNetUnavailable(error) && attempt < 1,
  });

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) void signOut();
  }, [query.error, signOut]);
  useEffect(() => {
    if (requestedSection) setSection(requestedSection);
  }, [requestedSection]);
  useEffect(() => setSemesterIds({}), [studyId]);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  if (isBootstrapping)
    return (
      <PaperScreen layout="section">
        <Text style={styles.syncing}>Restoring saved results…</Text>
      </PaperScreen>
    );
  const data = sessionToken ? query.data : demo;
  const rows = section === "courses" ? (data?.courseResults ?? []) : (data?.examResults ?? []);
  const semesterId =
    section === "exams"
      ? (semesterIds.exams ?? latestSemesterId(rows, data?.semesters))
      : (semesterIds.courses ?? latestSemesterId(rows, data?.semesters));

  return (
    <PaperScreen
      layout="section"
      refreshControl={
        sessionToken ? (
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.blue} />
        ) : undefined
      }
    >
      <View style={styles.chips}>
        <SketchChip
          active={section === "study"}
          label="Study results"
          onPress={() => setSection("study")}
          seed={449}
          style={{ paddingHorizontal: 15 }}
        />
        <SketchChip
          active={section === "courses"}
          label="Courses"
          onPress={() => setSection("courses")}
          seed={453}
          style={{ paddingHorizontal: 15 }}
        />
        <SketchChip
          active={section === "exams"}
          label="Exams"
          onPress={() => setSection("exams")}
          seed={457}
          style={{ paddingHorizontal: 15 }}
        />
      </View>
      {data ? <Summary data={data} /> : null}
      {sessionToken ? <CacheStatus query={query} /> : null}
      {query.isPending && !data ? <Text style={styles.syncing}>Syncing results…</Text> : null}
      {unavailable && !data ? <Text style={styles.unavailable}>No saved results yet. Check again later.</Text> : null}
      {query.isError && !data && !unavailable ? (
        <ErrorState message={query.error.message} retry={() => void query.refetch()} />
      ) : null}
      {data ? (
        <>
          {section === "study" ? (
            <>
              {(data.studyPrograms?.length ?? 0) > 1 ? (
                <ChoiceRow
                  label={data.studyProgram?.label ?? "Study programme"}
                  options={data.studyPrograms!}
                  value={data.studyProgram?.id ?? ""}
                  onChange={setStudyId}
                />
              ) : null}
              <StudyRows rows={data.studyResults} />
            </>
          ) : (
            <>
              <SemesterRow
                data={data}
                section={section}
                value={semesterId}
                onChange={(id) => setSemesterIds((current) => ({ ...current, [section]: id }))}
              />
              {section === "courses" ? (
                <CourseRows rows={data.courseResults} semesterId={semesterId} />
              ) : (
                <ExamRows rows={data.examResults} semesterId={semesterId} />
              )}
            </>
          )}
        </>
      ) : null}
    </PaperScreen>
  );
}

function Summary({ data }: { data: AcademicResults }) {
  return (
    <View style={styles.summary}>
      <SketchFrame fill={colors.surface} inset={4} radius={20} seed={481} stroke={colors.blue} strokeWidth={1.4} />
      <View style={styles.summaryMain}>
        <Text style={styles.gpa}>{data.completeGpa?.toFixed(2) ?? "—"}</Text>
        <Text style={styles.serif}>
          cumulative GPA{data.majorGpa != null ? ` · major ${data.majorGpa.toFixed(2)}` : ""}
        </Text>
      </View>
      <View style={styles.summaryCredits}>
        <Text style={styles.ects}>
          {data.totalCredits ?? "—"}
          {data.requiredCredits != null ? ` / ${data.requiredCredits}` : ""}
        </Text>
        <Text style={styles.eyebrow}>ECTS</Text>
      </View>
    </View>
  );
}

function numericAverage(rows: StudyResult[]) {
  const values = rows
    .map((row) => Number((row.grade ?? row.ectsGrade ?? "").replace(",", ".")))
    .filter((value) => Number.isFinite(value));
  return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2) : "—";
}

function StudyRows({ rows }: { rows: StudyResult[] }) {
  const sections = useMemo(() => studySections(rows), [rows]);
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(sections.slice(0, 1).map((section) => section.id)),
  );
  const allOpen = sections.length > 0 && sections.every((section) => expanded.has(section.id));
  if (!sections.length) return <EmptyState title="No study requirements" />;
  return (
    <View style={styles.block}>
      <View style={styles.sectionTop}>
        <Text style={styles.eyebrow}>
          {sections.reduce((count, section) => count + section.rows.length, 0)} modules · all semesters
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setExpanded(allOpen ? new Set() : new Set(sections.map((section) => section.id)))}
        >
          <Text style={[styles.serif, styles.blue]}>{allOpen ? "collapse all" : "expand all"}</Text>
        </Pressable>
      </View>
      {sections.map((section, index) => {
        const open = expanded.has(section.id);
        return (
          <View key={section.id} style={styles.groupCard}>
            <SketchFrame
              fill={colors.surface}
              inset={4}
              radius={20}
              seed={3501 + index * 31}
              stroke={open ? colors.blue : colors.line}
              strokeWidth={open ? 1.4 : 1.25}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              onPress={() =>
                setExpanded((current) => {
                  const next = new Set(current);
                  if (open) next.delete(section.id);
                  else next.add(section.id);
                  return next;
                })
              }
              style={styles.groupHead}
            >
              <Text style={styles.groupTitle}>{section.title}</Text>
              <Text style={styles.serif}>
                {section.rows.length} modules · ⌀ {numericAverage(section.rows)}
              </Text>
              <Text style={styles.glyph}>{open ? "−" : "+"}</Text>
            </Pressable>
            {open
              ? section.rows.map((row) => (
                  <View key={row.id} style={styles.resultRow}>
                    <Text style={styles.resultTitle}>{row.title.replaceAll("C++", "C\u2060+\u2060+")}</Text>
                    <Text style={styles.grade}>{row.grade || row.ectsGrade || row.status || "—"}</Text>
                    <Text style={styles.credit}>{row.credits != null ? `${row.credits} ECTS` : "—"}</Text>
                  </View>
                ))
              : null}
          </View>
        );
      })}
    </View>
  );
}

function ChoiceRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.choiceWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        style={styles.sectionTop}
      >
        <Text numberOfLines={2} style={[styles.eyebrow, styles.choiceLabel]}>
          {label}
        </Text>
        <Text style={[styles.serif, styles.blue]}>change</Text>
      </Pressable>
      {open
        ? options.map((option) => (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityState={{ selected: option.id === value }}
              onPress={() => {
                onChange(option.id);
                setOpen(false);
              }}
              style={styles.choice}
            >
              <Text style={[styles.choiceText, option.id === value ? styles.blue : null]}>{option.label}</Text>
              {option.id === value ? <Text style={styles.blue}>✓</Text> : null}
            </Pressable>
          ))
        : null}
    </View>
  );
}

function SemesterRow({
  data,
  section,
  value,
  onChange,
}: {
  data: AcademicResults;
  section: "courses" | "exams";
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const options = [{ id: "all", label: "All semesters" }, ...(data.semesters ?? [])];
  const selected = options.find((option) => option.id === value);
  const count = (section === "courses" ? data.courseResults : data.examResults).filter(
    (row) => value === "all" || row.semesterId === value,
  ).length;
  return (
    <View style={styles.choiceWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        style={styles.sectionTop}
      >
        <Text style={styles.eyebrow}>{selected?.label ?? "All semesters"}</Text>
        <Text style={styles.serif}>
          {count} {section === "courses" ? "registered" : "results"}
        </Text>
      </Pressable>
      {open
        ? options.map((option) => (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityState={{ selected: option.id === value }}
              onPress={() => {
                onChange(option.id);
                setOpen(false);
              }}
              style={styles.choice}
            >
              <Text style={[styles.choiceText, option.id === value ? styles.blue : null]}>{option.label}</Text>
              {option.id === value ? <Text style={styles.blue}>✓</Text> : null}
            </Pressable>
          ))
        : null}
    </View>
  );
}

function selectedRows<T extends CourseResult | ExamResult>(rows: T[], semesterId: string) {
  return rows.filter((row) => semesterId === "all" || row.semesterId === semesterId);
}

function CourseRows({ rows, semesterId }: { rows: CourseResult[]; semesterId: string }) {
  const selected = selectedRows(rows, semesterId);
  if (!selected.length) return <EmptyState title="No course results" detail="Try another semester." />;
  return (
    <View style={styles.block}>
      {selected.map((course, index) => (
        <View key={course.id} style={styles.itemCard}>
          <SketchFrame
            fill={colors.surface}
            inset={4}
            radius={20}
            seed={3901 + index * 23}
            stroke={colors.line}
            strokeWidth={1.25}
          />
          <View style={styles.itemCopy}>
            <Text style={styles.code}>{course.code ?? "Course"}</Text>
            <Text style={styles.itemTitle}>{course.title}</Text>
            <Text style={styles.serif}>{[course.status, course.semester].filter(Boolean).join(" · ")}</Text>
          </View>
          <View style={styles.itemOutcome}>
            <Text style={styles.gradeLarge}>{course.finalGrade || course.ectsGrade || "—"}</Text>
            <Text style={styles.credit}>{course.credits != null ? `${course.credits} ECTS` : "—"}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function dateBadge(value?: string) {
  if (!value) return { month: "—", day: "—" };
  const european = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/u);
  const date = european ? new Date(Number(european[3]), Number(european[2]) - 1, Number(european[1])) : new Date(value);
  if (Number.isNaN(date.valueOf())) return { month: "DATE", day: "—" };
  return {
    month: new Intl.DateTimeFormat("en", { month: "short" }).format(date).toUpperCase(),
    day: String(date.getDate()).padStart(2, "0"),
  };
}

function ExamRows({ rows, semesterId }: { rows: ExamResult[]; semesterId: string }) {
  const selected = selectedRows(rows, semesterId);
  if (!selected.length) return <EmptyState title="No exam results" detail="Try another semester." />;
  return (
    <View style={styles.block}>
      {selected.map((exam, index) => {
        const badge = dateBadge(exam.date);
        return (
          <View key={exam.id} style={styles.itemCard}>
            <SketchFrame
              fill={colors.surface}
              inset={4}
              radius={20}
              seed={4201 + index * 29}
              stroke={colors.line}
              strokeWidth={1.25}
            />
            <View style={styles.dateBadge}>
              <SketchFrame
                fill={colors.marker}
                inset={3}
                radius={12}
                seed={4301 + index * 19}
                stroke={colors.blue}
                strokeWidth={1.3}
                treatment="scribble"
              />
              <Text style={styles.month}>{badge.month}</Text>
              <Text style={styles.day}>{badge.day}</Text>
            </View>
            <View style={styles.itemCopy}>
              <Text style={styles.itemTitle}>{exam.title}</Text>
              <Text style={styles.place}>{[exam.code, exam.result].filter(Boolean).join(" · ") || "Exam result"}</Text>
              <Text style={styles.serif}>
                {[exam.assessment, exam.weight ? `${exam.weight} of final grade` : undefined]
                  .filter(Boolean)
                  .join(" · ") || exam.semester}
              </Text>
            </View>
            <Text style={styles.gradeLarge}>{exam.grade || "—"}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = {
  chips: { flexDirection: "row" as const, gap: 7 },
  summary: {
    paddingHorizontal: 18,
    paddingVertical: 15,
    flexDirection: "row" as const,
    alignItems: "flex-end" as const,
    gap: 16,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  summaryMain: { flex: 1, gap: 1 },
  summaryCredits: { flexShrink: 0, alignItems: "flex-end" as const, gap: 1 },
  gpa: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 34,
    fontWeight: "600" as const,
    letterSpacing: -1.4,
    lineHeight: 34,
  },
  ects: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 20,
    fontWeight: "600" as const,
    letterSpacing: -0.4,
  },
  serif: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15.5, lineHeight: 20 },
  eyebrow: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: "uppercase" as const,
  },
  blue: { color: colors.blue },
  block: { gap: 10 },
  sectionTop: {
    minHeight: 28,
    paddingHorizontal: 4,
    paddingVertical: 2,
    flexDirection: "row" as const,
    alignItems: "baseline" as const,
    justifyContent: "space-between" as const,
    gap: 12,
  },
  choiceLabel: { flex: 1, minWidth: 0, lineHeight: 16 },
  groupCard: {
    paddingHorizontal: 18,
    paddingVertical: 2,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  groupHead: {
    minHeight: 58,
    paddingVertical: 14,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  },
  groupTitle: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16.5,
    fontWeight: "600" as const,
    letterSpacing: -0.2,
  },
  glyph: { width: 14, color: colors.blue, fontFamily: fonts.regular, fontSize: 20, textAlign: "center" as const },
  resultRow: {
    minHeight: 52,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: "#EDF1F9",
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  },
  resultTitle: {
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 15.5,
    fontWeight: "500" as const,
    lineHeight: 20,
  },
  grade: {
    width: 46,
    color: colors.blue,
    fontFamily: fonts.semibold,
    fontSize: 16,
    fontWeight: "600" as const,
    textAlign: "right" as const,
  },
  credit: { width: 58, color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, textAlign: "right" as const },
  choiceWrap: { gap: 2 },
  choice: {
    minHeight: 48,
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderBottomColor: "#EDF1F9",
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  },
  choiceText: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 14.5 },
  itemCard: {
    paddingHorizontal: 18,
    paddingVertical: 15,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  itemCopy: { flex: 1, minWidth: 0, gap: 3 },
  itemOutcome: { flexShrink: 0, alignItems: "flex-end" as const, gap: 2 },
  code: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    letterSpacing: 1.2,
    textTransform: "uppercase" as const,
  },
  itemTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16.5,
    fontWeight: "600" as const,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  gradeLarge: {
    flexShrink: 0,
    color: colors.blue,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
  },
  place: { color: colors.blue, fontFamily: fonts.medium, fontSize: 15, fontWeight: "500" as const },
  dateBadge: {
    width: 54,
    minHeight: 54,
    flexShrink: 0,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 1,
    position: "relative" as const,
  },
  month: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 11,
    fontWeight: "600" as const,
    letterSpacing: 1.1,
  },
  day: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 20, fontWeight: "600" as const, lineHeight: 20 },
  syncing: {
    color: colors.metaOnMarker,
    fontFamily: fonts.serif,
    fontSize: 16,
    lineHeight: 21,
    paddingHorizontal: 4,
    paddingVertical: 10,
  },
  unavailable: { paddingVertical: 20, color: colors.muted, fontFamily: fonts.regular, fontSize: 13 },
};
