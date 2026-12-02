import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { campusNetApi } from "@/api/client";
import { visibleAcademicSections } from "@/campus/academic-calendar-model";
import { DetailScreen } from "@/components/detail-screen";
import { SketchFrame } from "@/components/drawably-native";
import { EmptyState, ErrorState, LoadingState } from "@/components/feedback";
import { colors, fonts } from "@/theme/tokens";

function compactCalendarDate(value: string): string {
  return value.replace(
    /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/giu,
    (month) => month.slice(0, 3),
  );
}

export function AcademicCalendarScreen({ onBack }: { onBack: () => void }) {
  const query = useQuery({
    queryKey: ["academic-calendar"],
    queryFn: async () => (await campusNetApi.academicCalendar()).data,
    staleTime: 6 * 60 * 60_000,
  });
  const sections = useMemo(() => visibleAcademicSections(query.data?.programs.degree ?? [], false), [query.data]);

  return (
    <DetailScreen title="academic calendar" subtitle={query.data?.academicYear?.replace(/\//gu, " / ")} onBack={onBack}>
      {query.isPending ? <LoadingState label="Loading calendar…" /> : null}
      {query.isError ? (
        <ErrorState message="The calendar could not be loaded." retry={() => void query.refetch()} />
      ) : null}
      {query.data && !sections.length ? <EmptyState title="No upcoming academic dates" /> : null}
      {sections.map((section, sectionIndex) => (
        <View key={section.title} style={styles.card}>
          <SketchFrame
            fill={colors.surface}
            inset={4}
            radius={20}
            seed={2411 + sectionIndex * 47}
            stroke={colors.line}
            strokeWidth={1.25}
          />
          <View style={styles.cardHead}>
            <Text style={styles.eyebrow}>{section.title}</Text>
          </View>
          {section.items.map((item, index) => (
            <View key={`${item.date}-${item.title}-${index}`} style={styles.row}>
              <Text accessibilityLabel={item.date} style={styles.date}>
                {compactCalendarDate(item.date)}
              </Text>
              <Text style={styles.title}>{item.title}</Text>
            </View>
          ))}
        </View>
      ))}
      {query.data ? <Text style={styles.footer}>degree programmes · foundation dates differ</Text> : null}
    </DetailScreen>
  );
}

const styles = {
  card: {
    paddingHorizontal: 18,
    paddingVertical: 4,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  cardHead: { paddingTop: 14, paddingBottom: 8 },
  eyebrow: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    letterSpacing: 1.3,
    textTransform: "uppercase" as const,
  },
  row: {
    minHeight: 56,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  },
  date: {
    width: 96,
    flexShrink: 0,
    color: colors.blue,
    fontFamily: fonts.semibold,
    fontSize: 15,
    fontWeight: "600" as const,
    lineHeight: 19,
  },
  title: { flex: 1, minWidth: 0, color: colors.ink, fontFamily: fonts.regular, fontSize: 16, lineHeight: 21 },
  footer: { padding: 4, color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15.5, lineHeight: 20 },
};
