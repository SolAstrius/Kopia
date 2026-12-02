import { useMemo, useState } from "react";
import { router } from "expo-router";
import { Linking, Pressable, RefreshControl, Text, View } from "react-native";
import type { Homework } from "@/api/types";
import { SketchFrame } from "@/components/drawably-native";
import { DrawnButton } from "@/components/drawn-button";
import { EmptyState, ErrorState, LoadingState } from "@/components/feedback";
import { PaperScreen } from "@/components/paper-screen";
import { useHomework } from "@/homework/use-homework";
import { colors, fonts, spacing } from "@/theme/tokens";

function fullDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function relativeDue(value: string) {
  const distance = Date.parse(value) - Date.now();
  const days = Math.ceil(distance / 86_400_000);
  if (days < 0) return fullDate(value);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

function isFinished(item: Homework) {
  return (
    Date.parse(item.dueAt) < Date.now() ||
    /submitted|graded|closed|completed/iu.test(
      [item.submissionStatus, item.gradingStatus, item.status].filter(Boolean).join(" "),
    )
  );
}

function readableNote(value: string): string {
  return value.replace(/^Note(?=[A-ZА-Я])/u, "").trim();
}

function readableCourse(value?: string) {
  return value?.replace(/^[A-Z]\d{2}_[A-Z]+-\d+(?:-[A-Z])?_/u, "") ?? "Assignment";
}

function value(label: string, text?: string) {
  return text ? (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text selectable style={styles.detailValue}>
        {text}
      </Text>
    </View>
  ) : null;
}

function HomeworkCard({ item, index }: { item: Homework; index: number }) {
  const [open, setOpen] = useState(false);
  const finished = isFinished(item);
  const urgent = !finished && Date.parse(item.dueAt) - Date.now() < 3 * 86_400_000;
  const note = readableNote(
    item.description ||
      item.submissionStatus ||
      item.gradingStatus ||
      (item.kind === "quiz" ? "Moodle quiz" : "Moodle assignment"),
  );
  const grade =
    item.grade ??
    (item.pointsAwarded != null
      ? `${item.pointsAwarded}${item.pointsPossible != null ? ` / ${item.pointsPossible}` : ""}`
      : undefined);
  return (
    <View style={styles.card}>
      <SketchFrame
        fill={colors.surface}
        inset={4}
        radius={20}
        seed={2901 + index * 31}
        stroke={urgent || open ? colors.blue : colors.line}
        strokeWidth={urgent || open ? 1.5 : 1.25}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={styles.cardHead}
      >
        <View style={styles.cardTop}>
          <Text style={styles.code}>
            {item.course ? readableCourse(item.course) : item.kind === "quiz" ? "Quiz" : "Assignment"}
          </Text>
          <View style={styles.dueCopy}>
            <View style={styles.duePill}>
              <SketchFrame
                fill={urgent ? colors.marker : colors.surface}
                inset={3}
                radius={999}
                seed={3101 + index * 17}
                stroke={urgent ? colors.blue : colors.line}
                strokeWidth={urgent ? 1.5 : 1.15}
                treatment={urgent ? "scribble" : "outline"}
              />
              <Text style={[styles.due, urgent ? styles.dueUrgent : null]}>
                {finished ? (grade ?? "past") : relativeDue(item.dueAt)}
              </Text>
            </View>
            <Text style={styles.expand}>{open ? "−" : "+"}</Text>
          </View>
        </View>
        <Text style={styles.title}>{item.title}</Text>
        {!open ? (
          <Text numberOfLines={2} style={styles.note}>
            {note}
          </Text>
        ) : null}
      </Pressable>
      {open ? (
        <View style={styles.details}>
          {value("Due", fullDate(item.dueAt))}
          {value("Closes", item.closeAt ? fullDate(item.closeAt) : undefined)}
          {value("Submission", item.submissionStatus)}
          {value("Grading", item.gradingStatus)}
          {value("Grade", grade)}
          {item.feedback?.trim() ? (
            <View style={styles.feedback}>
              <Text style={styles.feedbackLabel}>Feedback</Text>
              <Text selectable style={styles.descriptionText}>
                {item.feedback.trim()}
              </Text>
            </View>
          ) : null}
          {item.description ? (
            <View style={styles.description}>
              <Text style={styles.descriptionLabel}>Description</Text>
              <Text selectable style={styles.descriptionText}>
                {readableNote(item.description)}
              </Text>
            </View>
          ) : null}
          {item.files?.map((file) => (
            <Pressable
              key={file.url}
              accessibilityRole="link"
              onPress={() => void Linking.openURL(file.url)}
              style={styles.file}
            >
              <Text numberOfLines={2} style={styles.fileName}>
                {file.name}
              </Text>
              <Text style={styles.fileGlyph}>↗</Text>
            </Pressable>
          ))}
          {item.webUrl ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => void Linking.openURL(item.webUrl!)}
              style={styles.openButton}
            >
              <Text style={styles.openLabel}>Open in Moodle ↗</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function HomeworkScreen() {
  const [historyMonths, setHistoryMonths] = useState(2);
  const { query, sessionToken } = useHomework(historyMonths);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  const split = useMemo(() => {
    const rows = [...(query.data ?? [])].sort((left, right) => left.dueAt.localeCompare(right.dueAt));
    return { open: rows.filter((item) => !isFinished(item)), past: rows.filter(isFinished).reverse() };
  }, [query.data]);

  if (!sessionToken) {
    return (
      <PaperScreen layout="section">
        <EmptyState title="Connect CampusNet to see assignments" />
        <DrawnButton label="Connect CampusNet" onPress={() => router.push("/login")} />
      </PaperScreen>
    );
  }

  return (
    <PaperScreen
      layout="section"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.blue} />
      }
    >
      {split.open.length ? (
        <View style={styles.sectionTop}>
          <Text style={styles.eyebrow}>Due soon</Text>
        </View>
      ) : null}
      {query.isPending ? <LoadingState label="Loading assignments…" /> : null}
      {query.isError ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : "Homework could not be loaded."}
          retry={() => void query.refetch()}
        />
      ) : null}
      {!query.isError &&
        query.sourceErrors.map((message) => (
          <Text key={message} style={styles.sourceWarning}>
            {message}
          </Text>
        ))}
      {query.data && !query.isPending && !query.sourceErrors.length && !split.open.length ? (
        <EmptyState title="Nothing due soon" />
      ) : null}
      {split.open.map((item, index) => (
        <HomeworkCard key={item.id} item={item} index={index} />
      ))}

      {split.past.length ? (
        <>
          <View style={styles.sectionTop}>
            <Text style={styles.eyebrow}>Earlier</Text>
          </View>
          {split.past.map((item, index) => (
            <HomeworkCard key={item.id} item={item} index={index + split.open.length} />
          ))}
        </>
      ) : null}
      {historyMonths < 24 && query.data ? (
        <DrawnButton
          label="Show older assignments"
          variant="outline"
          disabled={query.isFetching}
          onPress={() => setHistoryMonths(24)}
        />
      ) : null}
    </PaperScreen>
  );
}

const styles = {
  sectionTop: {
    flexDirection: "row" as const,
    alignItems: "baseline" as const,
    justifyContent: "space-between" as const,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  eyebrow: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    letterSpacing: 1.3,
    textTransform: "uppercase" as const,
  },
  sourceWarning: {
    color: "#B22929",
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  card: { backgroundColor: colors.surface, borderRadius: 23, position: "relative" as const },
  cardHead: { paddingHorizontal: 18, paddingVertical: 15, gap: 3 },
  cardTop: { flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 8 },
  code: {
    flex: 1,
    minWidth: 0,
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    letterSpacing: 1.2,
    textTransform: "uppercase" as const,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  note: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15.5, lineHeight: 20 },
  dueCopy: { flexShrink: 0, flexDirection: "row" as const, alignItems: "center" as const, gap: 5 },
  duePill: {
    minHeight: 34,
    paddingHorizontal: 12,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    position: "relative" as const,
  },
  due: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14.5, fontWeight: "600" as const },
  dueUrgent: { color: colors.blue },
  expand: { width: 16, color: colors.blue, fontFamily: fonts.medium, fontSize: 20, textAlign: "center" as const },
  details: {
    marginHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: "#EDF1F9",
    gap: 10,
  },
  detailRow: { paddingTop: 9, flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 12 },
  detailLabel: {
    width: 94,
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    letterSpacing: 0.6,
    textTransform: "uppercase" as const,
  },
  descriptionLabel: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    letterSpacing: 1,
    textTransform: "uppercase" as const,
  },
  detailValue: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 20 },
  feedback: { backgroundColor: "#EDF2FC", borderRadius: 14, paddingHorizontal: 13, paddingVertical: 12, gap: 6 },
  feedbackLabel: { color: colors.blue, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
  description: { paddingTop: 9, gap: 5 },
  descriptionText: { color: colors.ink, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  file: {
    minHeight: spacing.touchTarget,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "#EDF2FC",
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 10,
  },
  fileName: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  fileGlyph: { color: colors.blue, fontFamily: fonts.semibold, fontSize: 17 },
  openButton: {
    minHeight: spacing.touchTarget,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: 14,
  },
  openLabel: { color: colors.blue, fontFamily: fonts.semibold, fontSize: 14.5 },
};
