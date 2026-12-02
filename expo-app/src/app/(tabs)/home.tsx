import { useMemo, useState } from "react";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { campusNetApi } from "@/api/client";
import { useSession } from "@/auth/use-session";
import { nearestTransit, transitDirectionFor, transitDisplayDestination, transitDue } from "@/campus/transit-model";
import { nextDiningPreview } from "@/campus/home-menu";
import { useProfile } from "@/profile/profile-provider";
import { CampusCardSheet } from "@/profile/campus-card-sheet";
import { useSecanda } from "@/secanda/use-secanda";
import { useSchedule } from "@/schedule/schedule-provider";
import { useHomework } from "@/homework/use-homework";
import { PaperScreen } from "@/components/paper-screen";
import { DrawnButton } from "@/components/drawn-button";
import { ScreenHeading } from "@/components/screen-heading";
import { SketchFrame } from "@/components/drawably-native";
import { AvatarCircle, SketchChip } from "@/components/sketch-components";
import { ScanPayButton } from "@/components/scan-pay-button";
import { colors, fonts, spacing } from "@/theme/tokens";
import { formatTime } from "@/utils/dates";
import { formatMoney, initials, relativeDay, relativeDue } from "@/utils/format";

type RideMode = "Bus" | "RS1";
type Venue = "College 3" | "Nordmetall";

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Berlin" }).format(
      new Date(),
    ),
  );
  if (hour < 12) return "good morning";
  if (hour < 18) return "good afternoon";
  return "good evening";
}

export default function HomeRoute() {
  const { width, fontScale } = useWindowDimensions();
  const stackedBalance = width < 360 || fontScale >= 1.2;
  const { displayName } = useProfile();
  const { sessionToken } = useSession();
  const secanda = useSecanda();
  const { query } = useSchedule();
  const { query: homeworkQuery, sessionToken: homeworkSession } = useHomework(0, 2);
  const transitQuery = useQuery({
    queryKey: ["transit", "all"],
    queryFn: async () => (await campusNetApi.transit()).data,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const [ride, setRide] = useState<RideMode>("Bus");
  const [venue, setVenue] = useState<Venue>("College 3");
  const [cardOpen, setCardOpen] = useState(false);
  const diningQuery = useQuery({
    queryKey: ["dining"],
    queryFn: async () => (await campusNetApi.dining()).data,
    staleTime: 10 * 60_000,
  });
  const account =
    secanda.wallet?.accounts.find((item) => item.id === secanda.wallet?.selectedAccountId) ??
    secanda.wallet?.accounts[0];
  const nextClass = useMemo(
    () =>
      (query.data ?? [])
        .filter((event) => new Date(event.startsAt).getTime() >= Date.now())
        .sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime())[0],
    [query.data],
  );
  const classDate = nextClass ? new Date(nextClass.startsAt) : null;
  const nextHomework = useMemo(
    () =>
      (homeworkQuery.data ?? [])
        .filter((item) => Date.parse(item.dueAt) >= Date.now())
        .sort((left, right) => left.dueAt.localeCompare(right.dueAt))[0],
    [homeworkQuery.data],
  );
  const homeworkTitle = nextHomework
    ? [nextHomework.course, nextHomework.title].filter(Boolean).join(" · ")
    : !homeworkSession
      ? "Sign in to load assignments"
      : homeworkQuery.isPending
        ? "Loading assignments…"
        : homeworkQuery.isError || homeworkQuery.sourceErrors.length
          ? "Homework is unavailable"
          : "Nothing due soon";
  const homeworkDue = nextHomework ? relativeDue(nextHomework.dueAt) : null;
  const rideRows = useMemo(
    () => nearestTransit(transitQuery.data?.departures ?? [], ride === "Bus" ? "Bus" : "Train", 4),
    [ride, transitQuery.data?.departures],
  );
  const menu = nextDiningPreview(diningQuery.data, venue);

  return (
    <PaperScreen layout="tab">
      <ScreenHeading
        title={greeting()}
        subtitle={new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(
          new Date(),
        )}
        action={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open ID card"
            onPress={() => setCardOpen(true)}
            style={styles.idButton}
          >
            <SketchFrame
              fill={colors.surface}
              inset={2}
              radius={24}
              roughness={0.85}
              seed={97}
              stroke={colors.blue}
              strokeWidth={1.3}
              treatment="outline"
            />
            <AvatarCircle initials={initials(displayName) || "K"} size={34} />
            <Text style={styles.idLabel}>ID</Text>
          </Pressable>
        }
      />

      <CampusCardSheet visible={cardOpen} onClose={() => setCardOpen(false)} />

      {!sessionToken ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/login")}
          style={{
            padding: 14,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.line,
            backgroundColor: colors.surface,
          }}
        >
          <Text style={{ color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 }}>Connect CampusNet</Text>
        </Pressable>
      ) : null}

      <View style={[styles.card, styles.balanceCard, stackedBalance && styles.stackedBalance]}>
        <SketchFrame inset={4} radius={20} seed={211} stroke={colors.blue} strokeWidth={1.65} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open wallet"
          onPress={() => router.push("/wallet")}
          style={styles.balanceCopy}
        >
          <Text selectable style={styles.balance} numberOfLines={1}>
            {account ? (account.hidesBalance ? "Hidden" : formatMoney(account.balance, account.currency)) : "—"}
          </Text>
          <Text selectable style={styles.serif16}>
            printer balance
          </Text>
        </Pressable>
        <View style={styles.walletActions}>
          <ScanPayButton onPress={() => router.push("/scan")} style={stackedBalance && styles.walletAction} />
          <DrawnButton
            label="Share"
            variant="outline"
            onPress={() => router.push({ pathname: "/wallet", params: { share: String(Date.now()) } })}
            style={stackedBalance && styles.walletAction}
          />
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open next lecture"
        onPress={() => router.push({ pathname: "/study", params: { mode: "today" } })}
        style={[styles.card, styles.infoCard]}
      >
        <SketchFrame inset={4} radius={20} seed={263} stroke={colors.blueLine} strokeWidth={1.45} />
        <View style={styles.cardTop}>
          <Text style={[styles.labelText, styles.accentLabel]}>Next lecture</Text>
          <Text selectable style={styles.blueSerif}>
            {classDate ? relativeDay(classDate) : ""}
          </Text>
        </View>
        <View style={styles.classRow}>
          {nextClass ? (
            <View style={styles.classTimeBadge}>
              <SketchFrame fill={colors.marker} inset={2} radius={8} seed={281} stroke="none" treatment="hatch" />
              <Text selectable style={styles.classTime}>
                {formatTime(nextClass.startsAt)}
              </Text>
            </View>
          ) : null}
          <Text selectable style={styles.classTitle} numberOfLines={2}>
            {nextClass?.title ??
              (!sessionToken ? "Connect CampusNet" : query.isPending ? "Loading schedule…" : "No upcoming lectures")}
          </Text>
        </View>
        <Text selectable style={styles.serif155} numberOfLines={2}>
          {nextClass
            ? [nextClass.location, nextClass.lecturer].filter(Boolean).join(" · ") || "Room not listed"
            : "Open Schedule to view your timetable"}
        </Text>
      </Pressable>

      <View style={[styles.card, styles.transportCard]}>
        <SketchFrame
          fill={colors.surface}
          inset={4}
          radius={20}
          roughness={0.85}
          seed={311}
          stroke={colors.line}
          strokeWidth={1.25}
        />
        <View style={styles.cardTop}>
          <Text style={styles.labelText}>Leaving campus</Text>
          <SegmentedControl
            options={[
              { label: "Bus", value: "Bus" },
              { label: "RS1", value: "RS1" },
            ]}
            value={ride}
            onChange={setRide}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open transport"
          onPress={() => router.push({ pathname: "/campus-resource", params: { id: "transport" } })}
          style={{ gap: 10 }}
        >
          {rideRows.map((row, index) => (
            <View key={row.id} style={styles.rideRow}>
              <View style={styles.lineBadge}>
                <SketchFrame
                  fill={ride === "Bus" ? colors.marker : colors.surface}
                  inset={3}
                  radius={10}
                  roughness={0.85}
                  seed={337 + index * 23}
                  stroke={colors.blue}
                  strokeWidth={1.3}
                  treatment={ride === "Bus" ? "scribble" : "outline"}
                />
                <Text style={styles.lineText}>{row.line}</Text>
              </View>
              <Text selectable={false} numberOfLines={1} ellipsizeMode="tail" style={styles.destination}>
                {ride === "Bus"
                  ? (transitDirectionFor(row) ?? transitDisplayDestination(row))
                  : row.destination.replace(/\s+/gu, " ")}
              </Text>
              <Text selectable style={styles.rideDue}>
                {transitDue(row)}
              </Text>
            </View>
          ))}
          {!rideRows.length ? (
            <Text selectable style={styles.transitStatus}>
              {transitQuery.isPending
                ? "Checking departures…"
                : transitQuery.isError
                  ? "Live departures are unavailable"
                  : "No upcoming departures"}
            </Text>
          ) : null}
        </Pressable>
      </View>

      <View style={[styles.card, styles.menuCard]}>
        <SketchFrame
          fill={colors.surface}
          inset={4}
          radius={20}
          roughness={0.85}
          seed={367}
          stroke={colors.line}
          strokeWidth={1.25}
        />
        <View style={styles.menuTop}>
          <Text style={styles.labelText}>{menu?.label ?? "Next meal"}</Text>
          <SegmentedControl
            options={[
              { label: "C3", value: "College 3" },
              { label: "Nord", value: "Nordmetall" },
            ]}
            value={venue}
            onChange={setVenue}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open campus food"
          onPress={() => router.push({ pathname: "/campus-resource", params: { id: "food", venue } })}
        >
          {menu?.rows.map((row) => (
            <View key={`${venue}-${row.title}`} style={styles.menuRow}>
              <Text selectable numberOfLines={3} style={styles.menuTitle}>
                {row.title}
              </Text>
              <Text selectable style={styles.menuPrice}>
                {row.price}
              </Text>
            </View>
          ))}
          <Text selectable style={styles.menuHours}>
            {menu?.hours ??
              (diningQuery.isPending
                ? "Loading menu…"
                : diningQuery.isError
                  ? "Menu unavailable · tap to retry"
                  : "No upcoming menu")}
          </Text>
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open homework"
        onPress={() => router.push({ pathname: "/study", params: { view: "homework" } })}
        style={[styles.card, styles.homeworkCard]}
      >
        <SketchFrame
          fill={colors.surface}
          inset={4}
          radius={20}
          roughness={0.85}
          seed={419}
          stroke={colors.line}
          strokeWidth={1.25}
        />
        <View style={styles.homeworkCopy}>
          <Text style={styles.labelText}>Homework due</Text>
          <Text selectable numberOfLines={2} style={styles.homeworkTitle}>
            {homeworkTitle}
          </Text>
        </View>
        {homeworkDue ? <Text style={styles.homeworkDue}>{homeworkDue}</Text> : null}
      </Pressable>
    </PaperScreen>
  );
}

function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ label: string; value: T }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segmentShell}>
      {options.map((option, index) => (
        <SketchChip
          key={option.value}
          active={value === option.value}
          label={option.label}
          seed={571 + index * 31}
          onPress={() => onChange(option.value)}
          style={styles.segmentOption}
        />
      ))}
    </View>
  );
}

const styles = {
  idButton: {
    minHeight: spacing.touchTarget,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: 24,
    position: "relative" as const,
  },
  idLabel: { color: colors.blue, fontFamily: fonts.semibold, fontSize: 12.5, letterSpacing: 0.4 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 23,
    overflow: "visible" as const,
    position: "relative" as const,
  },
  balanceCard: {
    backgroundColor: colors.blueWash,
    minHeight: 90,
    paddingHorizontal: 18,
    paddingVertical: 15,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 10,
  },
  stackedBalance: { flexDirection: "column" as const, alignItems: "stretch" as const },
  balanceCopy: { flex: 1, minWidth: 0, gap: 1 },
  balance: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 38,
    fontWeight: "600" as const,
    letterSpacing: -1.8,
    lineHeight: 40,
  },
  serif16: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 16, lineHeight: 20 },
  serif155: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 15.5, lineHeight: 20 },
  blueSerif: { color: colors.bluePressed, fontFamily: fonts.serif, fontSize: 16, lineHeight: 20 },
  walletActions: { flexDirection: "row" as const, flexShrink: 0, gap: 6 },
  walletAction: { flex: 1 },
  infoCard: { paddingHorizontal: 18, paddingVertical: 15, flexDirection: "column" as const, gap: 6 },
  cardTop: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 12,
  },
  labelText: {
    flexShrink: 1,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  },
  classRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 10 },
  accentLabel: { color: colors.bluePressed },
  classTimeBadge: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 9, backgroundColor: colors.blueWash },
  classTime: {
    color: colors.bluePressed,
    fontFamily: fonts.semibold,
    fontSize: 22,
    fontWeight: "600" as const,
    letterSpacing: -0.6,
  },
  classTitle: {
    color: colors.ink,
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
    letterSpacing: -0.2,
    lineHeight: 22,
  },
  transportCard: { paddingHorizontal: 18, paddingVertical: 15, flexDirection: "column" as const, gap: 10 },
  segmentShell: { flexDirection: "row" as const, flexShrink: 0, gap: 6 },
  segmentOption: { paddingHorizontal: 8 },
  rideRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, minHeight: 38 },
  lineBadge: {
    minWidth: 48,
    minHeight: 34,
    paddingHorizontal: 9,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    position: "relative" as const,
  },
  lineText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14.5, fontWeight: "600" as const },
  destination: {
    color: colors.ink,
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.medium,
    fontSize: 16,
    fontWeight: "500" as const,
    lineHeight: 22,
  },
  rideDue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, fontWeight: "600" as const },
  transitStatus: {
    paddingVertical: 9,
    color: colors.metaOnMarker,
    fontFamily: fonts.serif,
    fontSize: 15.5,
    lineHeight: 20,
  },
  menuCard: { paddingHorizontal: 18, paddingVertical: 4, flexDirection: "column" as const },
  menuTop: {
    paddingTop: 13,
    paddingBottom: 9,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 12,
  },
  menuRow: {
    minHeight: 41,
    paddingVertical: 10,
    borderTopColor: "#EDF1F9",
    borderTopWidth: 1,
    flexDirection: "row" as const,
    alignItems: "baseline" as const,
    gap: 12,
  },
  menuTitle: {
    color: colors.ink,
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.medium,
    fontSize: 15.5,
    fontWeight: "500" as const,
    lineHeight: 20,
  },
  menuPrice: { color: colors.ink, flexShrink: 0, fontFamily: fonts.semibold, fontSize: 15, fontWeight: "600" as const },
  menuHours: {
    color: colors.metaOnMarker,
    fontFamily: fonts.serif,
    fontSize: 15.5,
    lineHeight: 20,
    paddingVertical: 10,
    borderTopColor: "#EDF1F9",
    borderTopWidth: 1,
    marginBottom: 3,
  },
  homeworkCard: {
    paddingHorizontal: 18,
    paddingVertical: 15,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 14,
  },
  homeworkCopy: { flex: 1, minWidth: 0, flexDirection: "column" as const, gap: 3 },
  homeworkTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 17,
    fontWeight: "600" as const,
    letterSpacing: -0.2,
    lineHeight: 22,
  },
  homeworkDue: { color: colors.blue, fontFamily: fonts.semibold, fontSize: 16, fontWeight: "600" as const },
};
