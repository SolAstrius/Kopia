import { useProfile } from "@/profile/profile-provider";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { Alert, Pressable, Text, View } from "react-native";
import { useSession } from "@/auth/use-session";
import { DrawnButton } from "@/components/drawn-button";
import { ScanPayButton } from "@/components/scan-pay-button";
import { BalanceShareSheet } from "@/components/balance-share-sheet";
import { SketchFrame } from "@/components/drawably-native";
import { ErrorState, LoadingState } from "@/components/feedback";
import { PaperScreen } from "@/components/paper-screen";
import { ScreenHeading } from "@/components/screen-heading";
import { SketchChip } from "@/components/sketch-components";
import { useSecanda } from "@/secanda/use-secanda";
import {
  approvePaymentRequest,
  createBalanceShare,
  fetchBalanceShares,
  fetchPaymentRequests,
  fetchWalletFriends,
  rejectPaymentRequest,
  revokeBalanceShare,
} from "@/secanda/client";
import type { BalanceShareMode, DelegatedPaymentRequest, WalletActivity } from "@/secanda/types";
import { colors, fonts, spacing } from "@/theme/tokens";
import { addDays, startOfDay } from "@/utils/dates";

type ActivityFilter = "all" | "print" | "qr";

function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`.trim();
  }
}

function signedMoney(value: number, currency: string): string {
  return value > 0 ? `+${money(value, currency)}` : money(value, currency);
}

function activityKind(activity: WalletActivity): Exclude<ActivityFilter, "all"> | "other" {
  const source = `${activity.title} ${activity.category ?? ""}`.toLocaleLowerCase("en");
  if (/\b(?:print|copy|pages?)\b/u.test(source)) return "print";
  if (/\b(?:epurse|terminal|cafe|coffee|servery|cash desk|kasse)\b/u.test(source)) return "qr";
  return "other";
}

function activityDate(value: number): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function recentSpend(activities: WalletActivity[]) {
  const today = startOfDay(new Date());
  const from = addDays(today, -6).getTime();
  const until = addDays(today, 1).getTime();
  return activities.reduce(
    (total, item) => (item.amount < 0 && item.date >= from && item.date < until ? total - item.amount : total),
    0,
  );
}

export default function WalletRoute() {
  const params = useLocalSearchParams<{ share?: string }>();
  const { signOut } = useSession();
  const secanda = useSecanda();
  const { profile } = useProfile();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [shareOpen, setShareOpen] = useState(false);
  const handledShareLink = useRef<string | undefined>(undefined);
  const account =
    secanda.wallet?.accounts.find((candidate) => candidate.id === secanda.wallet?.selectedAccountId) ??
    secanda.wallet?.accounts[0];
  const activities = useMemo(() => account?.activities ?? [], [account]);
  const filteredActivities = useMemo(
    () => (filter === "all" ? activities : activities.filter((activity) => activityKind(activity) === filter)),
    [activities, filter],
  );
  const weekSpend = recentSpend(activities);

  useEffect(() => {
    if (params.share && params.share !== handledShareLink.current && account) {
      handledShareLink.current = params.share;
      setShareOpen(true);
    }
  }, [account, params.share]);

  const paymentRequests = useQuery({
    queryKey: ["secanda", "payment-requests", "incoming", secanda.session?.user.id],
    enabled: Boolean(secanda.session),
    refetchInterval: 5_000,
    queryFn: () => fetchPaymentRequests(secanda.session!, "incoming"),
  });
  const respondToPayment = useMutation({
    mutationFn: async ({ request, approve }: { request: DelegatedPaymentRequest; approve: boolean }) => {
      if (!secanda.session) throw new Error("Link SECANDA first.");
      if (approve) await approvePaymentRequest(secanda.session, request.id);
      else await rejectPaymentRequest(secanda.session, request.id);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["secanda", "payment-requests"] }),
        secanda.refresh(),
      ]);
    },
  });
  const friends = useQuery({
    queryKey: ["secanda", "friends", secanda.session?.user.id],
    enabled: Boolean(secanda.session && shareOpen),
    queryFn: () => fetchWalletFriends(secanda.session!),
  });
  const outgoingShares = useQuery({
    queryKey: ["secanda", "balance-shares", "outgoing", secanda.session?.user.id],
    enabled: Boolean(secanda.session),
    refetchInterval: shareOpen ? 5_000 : 30_000,
    queryFn: () => fetchBalanceShares(secanda.session!, "outgoing"),
  });
  const createShare = useMutation({
    mutationFn: async ({ recipientId, mode }: { recipientId: string; mode: BalanceShareMode }) => {
      if (!secanda.session) throw new Error("Link SECANDA first.");
      return createBalanceShare(secanda.session, recipientId, mode);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["secanda", "balance-shares"] });
    },
  });
  const revokeShare = useMutation({
    mutationFn: async (id: string) => {
      if (!secanda.session) throw new Error("Link SECANDA first.");
      await revokeBalanceShare(secanda.session, id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["secanda", "balance-shares"] });
    },
  });

  const approvePayment = (request: DelegatedPaymentRequest) => respondToPayment.mutate({ request, approve: true });
  const confirmApproval = (request: DelegatedPaymentRequest) => {
    if (profile.confirmPayments === false) {
      approvePayment(request);
      return;
    }
    Alert.alert(
      "Approve payment?",
      `${request.requesterName} is waiting at a campus terminal. Check the amount at the till before approving.`,
      [
        { text: "Not now", style: "cancel" },
        { text: "Approve", onPress: () => approvePayment(request) },
      ],
    );
  };

  if (!secanda.session && !secanda.isRestoring) return <Redirect href="/link-wallet" />;

  if (!account) {
    return (
      <PaperScreen layout="tab">
        <ScreenHeading title="wallet" />
        {secanda.error && !secanda.isBusy ? (
          <ErrorState message={secanda.error} retry={() => void secanda.refresh()} />
        ) : (
          <LoadingState label="Loading wallet…" />
        )}
      </PaperScreen>
    );
  }

  const balanceHidden = profile.hideBalance || account.hidesBalance;
  return (
    <PaperScreen layout="tab">
      <ScreenHeading title="wallet" />

      <View style={previewStyles.balanceCard}>
        <SketchFrame inset={4} radius={20} seed={211} stroke={colors.blue} strokeWidth={1.65} />
        <View>
          <Text style={[previewStyles.eyebrow, previewStyles.balanceLabel]}>Printer balance</Text>
          <Text selectable style={previewStyles.balance}>
            {balanceHidden ? "Hidden" : money(account.balance, account.currency)}
          </Text>
          {!balanceHidden && weekSpend > 0 ? (
            <Text style={previewStyles.meta}>{money(weekSpend, account.currency)} spent · last 7 days</Text>
          ) : null}
        </View>
        <View style={previewStyles.actions}>
          <ScanPayButton onPress={() => router.push("/scan")} style={{ flex: 1 }} />
          <DrawnButton label="Share balance" variant="outline" onPress={() => setShareOpen(true)} style={{ flex: 1 }} />
        </View>
      </View>

      <>
        {(paymentRequests.data ?? []).some((request) => request.status === "pending") ? (
          <View style={{ marginTop: 22 }}>
            <Text selectable style={styles.eyebrowNoMargin}>
              payment requests
            </Text>
            {(paymentRequests.data ?? [])
              .filter((request) => request.status === "pending")
              .map((request, index) => (
                <View key={request.id} style={styles.paymentRequest}>
                  <SketchFrame radius={14} seed={901 + index * 41} stroke={colors.line} strokeWidth={1.2} />
                  <Text selectable style={styles.requestTitle}>
                    Payment for {request.requesterName}
                  </Text>
                  <Text selectable style={styles.requestDetail}>
                    Expires{" "}
                    {new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(
                      new Date(request.expiresAt),
                    )}
                  </Text>
                  <View style={styles.requestActions}>
                    <DrawnButton
                      busy={respondToPayment.isPending}
                      label="Approve"
                      onPress={() => confirmApproval(request)}
                      style={{ flex: 1 }}
                    />
                    <DrawnButton
                      disabled={respondToPayment.isPending}
                      label="Decline"
                      variant="outline"
                      onPress={() => respondToPayment.mutate({ request, approve: false })}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              ))}
            {respondToPayment.error ? (
              <Text selectable style={styles.error}>
                {respondToPayment.error instanceof Error
                  ? respondToPayment.error.message
                  : "The request could not be handled."}
              </Text>
            ) : null}
          </View>
        ) : null}

        {!profile.hideBalance ? (
          <>
            <View style={previewStyles.filters}>
              <FilterButton active={filter === "all"} label="All" onPress={() => setFilter("all")} />
              <FilterButton active={filter === "qr"} label="QR pay" onPress={() => setFilter("qr")} />
              <FilterButton active={filter === "print"} label="Printing" onPress={() => setFilter("print")} />
            </View>

            <View style={previewStyles.transactionCard}>
              <SketchFrame
                fill={colors.surface}
                inset={4}
                radius={20}
                seed={457}
                stroke={colors.line}
                strokeWidth={1.25}
              />
              <View style={previewStyles.transactionTop}>
                <Text accessibilityRole="header" style={previewStyles.eyebrow}>
                  Transactions
                </Text>
              </View>
              {filteredActivities.length === 0 ? (
                <Text selectable style={styles.emptyActivity}>
                  {activities.length === 0 ? "No recent transactions." : "No transactions in this category."}
                </Text>
              ) : (
                filteredActivities.map((activity) => (
                  <View key={activity.id} style={previewStyles.transactionRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text selectable numberOfLines={2} style={previewStyles.transactionTitle}>
                        {activity.title}
                      </Text>
                      <Text selectable style={previewStyles.transactionDate}>
                        {activityDate(activity.date)}
                      </Text>
                    </View>
                    <Text
                      selectable
                      style={[previewStyles.transactionAmount, activity.amount > 0 ? { color: colors.blue } : null]}
                    >
                      {signedMoney(activity.amount, account.currency)}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        ) : null}

        {secanda.wallet && secanda.wallet.accounts.length > 1 ? (
          <View style={styles.accountList}>
            {secanda.wallet.accounts.map((candidate, index) => {
              const active = candidate.id === account.id;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  key={candidate.id}
                  onPress={() => secanda.selectAccount(candidate.id)}
                  style={styles.accountChip}
                >
                  <SketchFrame
                    fill={colors.marker}
                    radius={15}
                    seed={index * 61 + 37}
                    stroke={active ? colors.blue : colors.lineStrong}
                    treatment={active ? "scribble" : "outline"}
                  />
                  <Text
                    selectable
                    style={{
                      color: active ? colors.ink : colors.muted,
                      fontFamily: active ? fonts.semibold : fonts.regular,
                      fontSize: 12,
                    }}
                  >
                    Account {index + 1}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {secanda.error ? (
          <Text selectable style={styles.error}>
            {secanda.error}
          </Text>
        ) : null}
      </>

      <View style={previewStyles.footer}>
        <Pressable accessibilityRole="button" onPress={() => void secanda.unlink()} style={previewStyles.footerButton}>
          <Text style={previewStyles.footerLink}>Unlink SECANDA card</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => void signOut()} style={previewStyles.footerButton}>
          <Text style={previewStyles.footerLink}>Sign out of CampusNet</Text>
        </Pressable>
      </View>
      <BalanceShareSheet
        busy={createShare.isPending || revokeShare.isPending}
        error={
          (createShare.error instanceof Error ? createShare.error.message : undefined) ??
          (revokeShare.error instanceof Error ? revokeShare.error.message : undefined) ??
          (friends.error instanceof Error ? friends.error.message : undefined) ??
          (outgoingShares.error instanceof Error ? outgoingShares.error.message : undefined)
        }
        friends={friends.data ?? []}
        grants={outgoingShares.data ?? []}
        onClose={() => setShareOpen(false)}
        onCreate={(recipientId, mode) => createShare.mutate({ recipientId, mode })}
        onRevoke={(id) => revokeShare.mutate(id)}
        visible={shareOpen}
      />
    </PaperScreen>
  );
}

function FilterButton({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <SketchChip
      active={active}
      label={label}
      onPress={onPress}
      seed={label.length * 41}
      style={{ paddingHorizontal: 16 }}
    />
  );
}

const styles = {
  eyebrowNoMargin: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5 },
  emptyActivity: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, paddingVertical: 12 },
  accountList: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
  accountChip: {
    minHeight: spacing.touchTarget,
    justifyContent: "center" as const,
    paddingHorizontal: 12,
    position: "relative" as const,
  },
  error: { color: colors.error, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  paymentRequest: { marginTop: 10, padding: 14, position: "relative" as const },
  requestTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  requestDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 4 },
  requestActions: { flexDirection: "row" as const, gap: 10, marginTop: 13 },
};

const previewStyles = {
  balanceCard: {
    paddingHorizontal: 18,
    paddingVertical: 15,
    gap: 12,
    backgroundColor: colors.blueWash,
    borderRadius: 23,
    position: "relative" as const,
  },
  balanceLabel: { color: colors.bluePressed },
  balance: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 44,
    fontWeight: "600" as const,
    letterSpacing: -2,
    lineHeight: 46,
  },
  meta: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: "row" as const, gap: 10 },
  filters: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
  transactionCard: {
    paddingHorizontal: 18,
    paddingVertical: 4,
    backgroundColor: colors.surface,
    borderRadius: 23,
    position: "relative" as const,
  },
  transactionTop: { paddingTop: 12, paddingBottom: 8 },
  eyebrow: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    letterSpacing: 1.3,
    textTransform: "uppercase" as const,
  },
  transactionRow: {
    minHeight: 61,
    paddingVertical: 13,
    borderTopColor: "#EDF1F9",
    borderTopWidth: 1,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 14,
  },
  transactionTitle: { color: colors.ink, fontFamily: fonts.medium, fontSize: 16, fontWeight: "500" as const },
  transactionDate: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5 },
  transactionAmount: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, fontWeight: "600" as const },
  footer: { paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: colors.line },
  footerButton: { minHeight: spacing.touchTarget, justifyContent: "center" as const, alignSelf: "flex-start" as const },
  footerLink: { color: colors.muted, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
};
