import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { campusNetApi } from "@/api/client";
import type { CampusEvent } from "@/api/types";
import { useSession } from "@/auth/use-session";
import { DetailScreen } from "@/components/detail-screen";
import { DrawnButton } from "@/components/drawn-button";
import { SketchFrame } from "@/components/drawably-native";
import { EmptyState, ErrorState, LoadingState } from "@/components/feedback";
import { SketchChip, SketchField } from "@/components/sketch-components";
import { colors, fonts, spacing } from "@/theme/tokens";

type EventFilter = "all" | "week";

export function CampusEventsScreen({ onBack }: { onBack: () => void }) {
  const { sessionToken } = useSession();
  const [eventOpen, setEventOpen] = useState(false);
  const [filter, setFilter] = useState<EventFilter>("all");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const query = useQuery({ queryKey: ["campus-events"], queryFn: async () => (await campusNetApi.events()).data });
  const events = useMemo(() => {
    const week = now + 7 * 24 * 60 * 60 * 1_000;
    return (query.data ?? []).filter(
      (event) => Date.parse(event.startsAt) >= now && (filter === "all" || Date.parse(event.startsAt) <= week),
    );
  }, [filter, now, query.data]);
  return (
    <>
      <DetailScreen
        title="campus events"
        onBack={onBack}
        action={sessionToken ? { label: "Add campus event", glyph: "+", onPress: () => setEventOpen(true) } : undefined}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => void query.refetch()}
            tintColor={colors.blue}
          />
        }
      >
        <View style={styles.filters}>
          <SketchChip active={filter === "all"} label="All" onPress={() => setFilter("all")} seed={709} />
          <SketchChip active={filter === "week"} label="This week" onPress={() => setFilter("week")} seed={719} />
        </View>
        {query.isPending ? <LoadingState label="Loading events…" /> : null}
        {query.isError ? (
          <ErrorState
            message={query.error instanceof Error ? query.error.message : "Campus events could not be loaded."}
            retry={() => void query.refetch()}
          />
        ) : null}
        {query.data && events.length === 0 ? (
          <EmptyState title={filter === "all" ? "No upcoming events" : "No events this week"} />
        ) : null}
        {events.map((event) => (
          <EventCard event={event} key={event.id} />
        ))}
      </DetailScreen>
      <AddEventSheet visible={eventOpen} onClose={() => setEventOpen(false)} sessionToken={sessionToken} />
    </>
  );
}

function EventCard({ event }: { event: CampusEvent }) {
  const date = new Date(event.startsAt);
  const month = new Intl.DateTimeFormat("en", { month: "short", timeZone: "Europe/Berlin" }).format(date).toUpperCase();
  const day = new Intl.DateTimeFormat("en", { day: "numeric", timeZone: "Europe/Berlin" }).format(date);
  const time = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(
    date,
  );
  return (
    <Pressable
      accessibilityRole={event.url ? "link" : undefined}
      onPress={event.url ? () => void Linking.openURL(event.url!) : undefined}
      style={styles.card}
    >
      <SketchFrame
        radius={20}
        inset={4}
        seed={Number.parseInt(event.id.slice(0, 6), 16) || 733}
        stroke={colors.line}
        strokeWidth={1.2}
      />
      <View style={styles.dateBox}>
        <SketchFrame
          fill={colors.marker}
          radius={10}
          seed={Number.parseInt(event.id.slice(-6), 16) || 739}
          stroke={colors.blue}
          strokeWidth={1.3}
          treatment="scribble"
        />
        <Text selectable style={styles.month}>
          {month}
        </Text>
        <Text selectable style={styles.day}>
          {day}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text selectable style={styles.eventTitle}>
          {event.title}
        </Text>
        <Text selectable style={styles.place}>
          {[event.location, time].filter(Boolean).join(" · ")}
        </Text>
        {event.category || event.community ? (
          <View style={styles.eventMeta}>
            {event.category ? (
              <View style={styles.tag}>
                <SketchFrame radius={99} seed={743} stroke={colors.lineStrong} strokeWidth={1.1} />
                <Text selectable numberOfLines={1} style={styles.tagText}>
                  {event.category}
                </Text>
              </View>
            ) : null}
            {event.community ? <Text style={styles.community}>Added by {event.authorName}</Text> : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function AddEventSheet({
  visible,
  onClose,
  sessionToken,
}: {
  visible: boolean;
  onClose: () => void;
  sessionToken: string | null;
}) {
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("18:00");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("");
  const [url, setUrl] = useState("");
  const mutation = useMutation({
    mutationFn: () => {
      if (!sessionToken) throw new Error("Connect CampusNet first.");
      const startsAt = new Date(`${date}T${time}:00`);
      if (Number.isNaN(startsAt.valueOf())) throw new Error("Use date YYYY-MM-DD and time HH:MM.");
      return campusNetApi.createEvent(sessionToken, {
        title,
        startsAt: startsAt.toISOString(),
        location: location.trim() || undefined,
        category: category.trim() || undefined,
        url: url.trim() || undefined,
      });
    },
    onSuccess: (result) => {
      client.setQueryData<CampusEvent[]>(["campus-events"], (current) =>
        [...(current ?? []), result.data].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
      );
      setTitle("");
      setDate("");
      setLocation("");
      setCategory("");
      setUrl("");
      onClose();
    },
  });
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView
        contentContainerStyle={[
          styles.modal,
          { paddingTop: Platform.OS === "android" ? insets.top + 24 : 24, paddingBottom: Math.max(insets.bottom, 24) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.modalHeader}>
          <Text accessibilityRole="header" style={styles.modalTitle}>
            Add campus event
          </Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.cancelButton}>
            <Text style={styles.cancel}>Cancel</Text>
          </Pressable>
        </View>
        <SketchField label="Title" value={title} onChangeText={setTitle} />
        <SketchField
          label="Date"
          value={date}
          onChangeText={setDate}
          placeholder="YYYY-MM-DD"
          keyboardType="numbers-and-punctuation"
        />
        <SketchField
          label="Time"
          value={time}
          onChangeText={setTime}
          placeholder="HH:MM"
          keyboardType="numbers-and-punctuation"
        />
        <SketchField label="Location" value={location} onChangeText={setLocation} placeholder="Optional" />
        <SketchField label="Category" value={category} onChangeText={setCategory} placeholder="Optional" />
        <SketchField
          label="Link"
          value={url}
          onChangeText={setUrl}
          placeholder="Optional"
          autoCapitalize="none"
          keyboardType="url"
        />
        {mutation.isError ? <Text style={styles.mutationError}>{mutation.error.message}</Text> : null}
        <DrawnButton
          label="Publish event"
          busy={mutation.isPending}
          disabled={title.trim().length < 2 || !date.trim()}
          onPress={() => mutation.mutate()}
        />
        <Text style={styles.disclaimer}>
          The event is visible to everyone using KOPIA. Your current KOPIA display name is shown as the author.
        </Text>
      </ScrollView>
    </Modal>
  );
}

const styles = {
  filters: { flexDirection: "row" as const, gap: 8 },
  card: {
    flexDirection: "row" as const,
    gap: 12,
    alignItems: "center" as const,
    padding: 16,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  dateBox: {
    width: 52,
    minHeight: 52,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingVertical: 7,
    position: "relative" as const,
  },
  month: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9.5, letterSpacing: 1.1 },
  day: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 19, lineHeight: 21 },
  eventTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -0.15 },
  place: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, marginTop: 3 },
  eventMeta: { flexDirection: "row" as const, gap: 10, alignItems: "center" as const, marginTop: 7 },
  tag: { paddingHorizontal: 9, paddingVertical: 3, position: "relative" as const, maxWidth: "78%" as const },
  tagText: { color: colors.blue, fontFamily: fonts.semibold, fontSize: 10 },
  community: { color: colors.success, fontFamily: fonts.medium, fontSize: 11.5 },
  modal: { padding: 24, gap: 14 },
  modalHeader: {
    flexDirection: "row" as const,
    justifyContent: "space-between" as const,
    alignItems: "center" as const,
  },
  modalTitle: { fontFamily: fonts.semibold, fontSize: 24, color: colors.ink, flexShrink: 1 },
  cancelButton: { minHeight: spacing.touchTarget, justifyContent: "center" as const },
  cancel: { fontFamily: fonts.medium, color: colors.blue },
  mutationError: { fontFamily: fonts.regular, fontSize: 12, color: colors.error },
  disclaimer: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 17, color: colors.muted },
};
