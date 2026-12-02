import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DrawnButton } from "@/components/drawn-button";
import { SketchFrame } from "@/components/drawably-native";
import type { BalanceShareGrant, BalanceShareMode, WalletFriend } from "@/secanda/types";
import { colors, fonts } from "@/theme/tokens";

const modes: Array<{ id: BalanceShareMode; title: string; detail: string }> = [
  { id: "once", title: "1 transaction", detail: "Ends after one successful terminal operation" },
  { id: "day", title: "1 day", detail: "Can be used until this time tomorrow" },
  { id: "week", title: "1 week", detail: "Can be used for the next 7 days" },
  { id: "month", title: "1 month", detail: "Can be used for the next 30 days" },
];

function shareStatus(grant: BalanceShareGrant): string {
  if (grant.status === "uncertain") return "result unknown · blocked to prevent a duplicate charge";
  if (grant.status === "processing") return "terminal operation in progress";
  if (grant.status !== "active") return grant.status;
  const until = new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(grant.expiresAt));
  return grant.mode === "once" ? `unused · expires ${until}` : `${grant.usedCount} uses · until ${until}`;
}

export function BalanceShareSheet({
  visible,
  friends,
  grants,
  busy,
  error,
  onClose,
  onCreate,
  onRevoke,
}: {
  visible: boolean;
  friends: WalletFriend[];
  grants: BalanceShareGrant[];
  busy: boolean;
  error?: string;
  onClose: () => void;
  onCreate: (recipientId: string, mode: BalanceShareMode) => void;
  onRevoke: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const insets = useSafeAreaInsets();
  const [recipient, setRecipient] = useState<WalletFriend | null>(null);
  const [mode, setMode] = useState<BalanceShareMode>("once");
  const filteredFriends = friends.filter((friend) =>
    `${friend.fullName} ${friend.email ?? friend.emailHint}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );

  useEffect(() => {
    if (!visible) {
      setRecipient(null);
      setSearch("");
      setMode("once");
    }
  }, [visible]);

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.scrim}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 16 }}>
              <Text selectable style={styles.title}>
                share balance
              </Text>
              <Text selectable style={styles.subtitle}>
                they can pay at a terminal from your balance for the period you choose
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close balance sharing"
              onPress={onClose}
              style={{ minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" }}
            >
              <Text selectable style={styles.close}>
                Close
              </Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={{ gap: 18, paddingBottom: Math.max(insets.bottom, 24) }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentInsetAdjustmentBehavior="automatic"
            showsVerticalScrollIndicator={false}
          >
            <View style={{ gap: 9 }}>
              <Text selectable style={styles.eyebrow}>
                With
              </Text>
              <View style={styles.searchShell}>
                <SketchFrame
                  fill={colors.surface}
                  radius={16}
                  inset={4}
                  seed={389}
                  stroke={colors.line}
                  strokeWidth={1.2}
                />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search name or email"
                  placeholderTextColor={colors.metaOnMarker}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Search people"
                  style={styles.searchInput}
                />
              </View>
              {friends.length === 0 ? (
                <Text selectable style={styles.empty}>
                  No other linked KOPIA wallets are available yet.
                </Text>
              ) : filteredFriends.length === 0 ? (
                <Text selectable style={styles.empty}>
                  No matching wallets. Try another name or email.
                </Text>
              ) : (
                filteredFriends.map((friend, index) => {
                  const active = friend.id === recipient?.id;
                  return (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      key={friend.id}
                      onPress={() => setRecipient(friend)}
                      style={styles.option}
                    >
                      <SketchFrame
                        fill={colors.marker}
                        radius={16}
                        inset={4}
                        seed={401 + index * 37}
                        stroke={active ? colors.blue : colors.line}
                        strokeWidth={active ? 1.5 : 1.15}
                        treatment={active ? "scribble" : "outline"}
                      />
                      <View style={{ flex: 1 }}>
                        <Text selectable style={styles.optionTitle}>
                          {friend.fullName}
                        </Text>
                        <Text selectable style={styles.optionDetail}>
                          {friend.email ?? friend.emailHint}
                          {friend.connected === false ? " · reconnect required" : ""}
                        </Text>
                      </View>
                      <View style={styles.check}>
                        {active ? (
                          <SketchFrame shape="check" seed={503 + index * 19} stroke={colors.blue} strokeWidth={1.8} />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })
              )}
            </View>

            <View style={{ gap: 9 }}>
              <Text selectable style={styles.eyebrow}>
                For
              </Text>
              <View style={styles.durationOptions}>
                {modes.map((candidate, index) => {
                  const active = candidate.id === mode;
                  return (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      key={candidate.id}
                      onPress={() => setMode(candidate.id)}
                      style={styles.durationOption}
                    >
                      <SketchFrame
                        fill={colors.marker}
                        radius={999}
                        inset={3}
                        seed={617 + index * 41}
                        stroke={active ? colors.blue : colors.line}
                        strokeWidth={active ? 1.5 : 1.15}
                        treatment={active ? "scribble" : "outline"}
                      />
                      <Text
                        style={[styles.durationTitle, active && { color: colors.blue, fontFamily: fonts.semibold }]}
                      >
                        {candidate.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text selectable style={styles.subtitle}>
                {modes.find((candidate) => candidate.id === mode)?.detail}
              </Text>
            </View>

            {error ? (
              <Text selectable style={styles.error}>
                {error}
              </Text>
            ) : null}
            <Text selectable style={styles.notice}>
              You can revoke access at any time. Payments already in progress may still finish.
            </Text>
            <DrawnButton
              variant="outline"
              busy={busy}
              disabled={!recipient}
              label={recipient ? `Share with ${recipient.fullName.split(/\s+/u)[0]}` : "Choose a person"}
              onPress={() => recipient && onCreate(recipient.id, mode)}
            />

            {grants.length > 0 ? (
              <View style={{ gap: 9 }}>
                <Text selectable style={styles.eyebrow}>
                  your shares
                </Text>
                {grants.map((grant, index) => (
                  <View key={grant.id} style={styles.grant}>
                    <SketchFrame radius={13} seed={823 + index * 47} stroke={colors.line} strokeWidth={1.15} />
                    <View style={{ flex: 1 }}>
                      <Text selectable style={styles.optionTitle}>
                        {grant.recipientName} · {modes.find((item) => item.id === grant.mode)?.title}
                      </Text>
                      <Text selectable style={styles.optionDetail}>
                        {shareStatus(grant)}
                      </Text>
                    </View>
                    {grant.status === "active" || grant.status === "processing" || grant.status === "uncertain" ? (
                      <Pressable accessibilityRole="button" disabled={busy} onPress={() => onRevoke(grant.id)}>
                        <Text selectable style={styles.revoke}>
                          Revoke
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = {
  scrim: { flex: 1, backgroundColor: "rgba(16,30,56,0.28)", justifyContent: "flex-end" as const },
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    maxHeight: "88%" as const,
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  header: { flexDirection: "row" as const, alignItems: "flex-start" as const, paddingBottom: 14 },
  title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 26, lineHeight: 30, letterSpacing: -0.9 },
  subtitle: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 16, lineHeight: 22, marginTop: 4 },
  close: { color: colors.blue, fontFamily: fonts.semibold, fontSize: 15, padding: 4 },
  eyebrow: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    letterSpacing: 1.3,
    textTransform: "uppercase" as const,
    paddingHorizontal: 4,
    paddingTop: 6,
  },
  empty: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 16, lineHeight: 22, paddingVertical: 8 },
  searchShell: { position: "relative" as const, backgroundColor: colors.surface, borderRadius: 16 },
  searchInput: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: colors.ink,
    fontFamily: fonts.serif,
    fontSize: 16.5,
  },
  option: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: colors.surface,
    position: "relative" as const,
    flexDirection: "row" as const,
    gap: 12,
    alignItems: "center" as const,
  },
  optionTitle: { color: colors.ink, fontFamily: fonts.medium, fontSize: 16 },
  optionDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 18, marginTop: 1 },
  durationOptions: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
  durationOption: {
    position: "relative" as const,
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: colors.surface,
    justifyContent: "center" as const,
  },
  durationTitle: { color: colors.metaOnMarker, fontFamily: fonts.medium, fontSize: 14 },
  notice: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  check: { width: 18, height: 18, position: "relative" as const },
  error: { color: colors.error, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  grant: {
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 10,
    position: "relative" as const,
    flexDirection: "row" as const,
    gap: 12,
    alignItems: "center" as const,
  },
  revoke: { color: colors.error, fontFamily: fonts.medium, fontSize: 12.5, paddingVertical: 8 },
};
