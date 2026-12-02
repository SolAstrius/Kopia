import { useEffect, useState } from "react";
import { Alert, Image, Linking, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import Constants from "expo-constants";
import { router } from "expo-router";
import { useSession } from "@/auth/use-session";
import { DrawnButton } from "@/components/drawn-button";
import { useSecanda } from "@/secanda/use-secanda";
import { colors, fonts } from "@/theme/tokens";
import { choosePhoto, removePhoto } from "./photo";
import { useProfile } from "./profile-provider";

function splitSecandaName(value: string): [string, string] {
  const normalized = value.trim().replace(/\s+/g, " ");
  if (!normalized) return ["", ""];
  if (normalized.includes(",")) {
    const [last, ...first] = normalized.split(",");
    return [first.join(",").trim(), last.trim()];
  }
  const parts = normalized.split(" ");
  return parts.length === 1 ? [parts[0] ?? "", ""] : [parts.slice(0, -1).join(" "), parts.at(-1) ?? ""];
}

export function PersonalSettings({ onClose }: { onClose: () => void }) {
  const { profile, displayName, save } = useProfile();
  const { isAuthenticated, signOut } = useSession();
  const secanda = useSecanda();
  const secandaName = secanda.session?.user.fullName ?? secanda.wallet?.cards?.[0]?.personName ?? profile.chosenName;
  const [name, setName] = useState(() => splitSecandaName(secandaName));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setName(splitSecandaName(secandaName)), [secandaName]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const saveName = () =>
    run(async () => {
      const [first, last] = name.map((part) => part.trim());
      if (!first || !last) throw new Error("Enter a first and last name.");
      await secanda.updateName(first, last);
      await save({ ...profile, chosenName: `${first} ${last}` });
    });
  const photo = () =>
    run(async () => {
      const uri = await choosePhoto();
      if (!uri) return;
      await save({ ...profile, photoUri: uri });
      if (profile.photoUri) removePhoto(profile.photoUri);
    });

  return (
    <View style={styles.settings}>
      <View style={styles.identity}>
        {profile.photoUri ? (
          <Image source={{ uri: profile.photoUri }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.initials]}>
            <Text style={styles.name}>
              {displayName
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0])
                .join("")}
            </Text>
          </View>
        )}
        <Text style={[styles.name, styles.fill]}>{displayName}</Text>
      </View>

      <View style={styles.fields}>
        {secanda.session ? (
          <>
            <Text accessibilityRole="header" style={styles.heading}>
              Name on campus card
            </Text>
            <TextInput
              value={name[0]}
              onChangeText={(first) => setName(([, last]) => [first, last])}
              maxLength={100}
              autoCapitalize="words"
              autoComplete="given-name"
              placeholder="First name"
              accessibilityLabel="First name on campus card"
              editable={!busy}
              style={styles.input}
            />
            <TextInput
              value={name[1]}
              onChangeText={(last) => setName(([first]) => [first, last])}
              maxLength={100}
              autoCapitalize="words"
              autoComplete="family-name"
              placeholder="Last name"
              accessibilityLabel="Last name on campus card"
              editable={!busy}
              style={styles.input}
            />
            <Text style={styles.detail}>This also changes your name in SECANDA and Chat.</Text>
            <DrawnButton label="Save name" variant="outline" disabled={busy} onPress={() => void saveName()} />
          </>
        ) : (
          <Text style={styles.detail}>Link SECANDA to edit your campus card name.</Text>
        )}
        <DrawnButton
          label={profile.photoUri ? "Change photo" : "Add photo"}
          variant="quiet"
          disabled={busy}
          onPress={() => void photo()}
        />
        {profile.photoUri ? (
          <DrawnButton
            label="Remove photo"
            variant="quiet"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const previousPhoto = profile.photoUri;
                await save({ ...profile, photoUri: undefined });
                if (previousPhoto) removePhoto(previousPhoto);
              })
            }
          />
        ) : null}
      </View>
      {error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.detail, styles.error]}>
          {error}
        </Text>
      ) : null}

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>
          Wallet
        </Text>
        <Setting
          label="Hide wallet activity"
          detail="Hides your balance and transactions."
          value={profile.hideBalance ?? false}
          disabled={busy}
          onValueChange={(hideBalance) => void run(() => save({ ...profile, hideBalance }))}
        />
        <Setting
          label="Instant Scan & Pay"
          detail="Pay as soon as you scan a terminal QR code."
          value={profile.instantPayments !== false}
          disabled={busy}
          onValueChange={(instantPayments) => void run(() => save({ ...profile, instantPayments }))}
        />
        <Setting
          label="Confirm shared payments"
          detail="Ask before paying a request from someone using your balance."
          value={profile.confirmPayments !== false}
          disabled={busy}
          onValueChange={(confirmPayments) => void run(() => save({ ...profile, confirmPayments }))}
        />
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>
          Accounts
        </Text>
        <DrawnButton
          label={isAuthenticated ? "Disconnect CampusNet" : "Connect CampusNet"}
          variant="quiet"
          onPress={() => {
            if (isAuthenticated) {
              Alert.alert("Disconnect CampusNet?", "Saved academic data will be removed from this device.", [
                { text: "Cancel", style: "cancel" },
                { text: "Disconnect", style: "destructive", onPress: () => void signOut() },
              ]);
            } else {
              onClose();
              router.push("/login");
            }
          }}
        />
        {secanda.session ? (
          <DrawnButton
            label="Unlink SECANDA"
            variant="quiet"
            onPress={() =>
              Alert.alert("Unlink SECANDA?", "This removes the wallet from this device.", [
                { text: "Cancel", style: "cancel" },
                { text: "Unlink", style: "destructive", onPress: () => void secanda.unlink() },
              ])
            }
          />
        ) : null}
        <DrawnButton label="System settings" variant="outline" onPress={() => void Linking.openSettings()} />
        <DrawnButton
          label="Privacy policy"
          variant="outline"
          onPress={() => void Linking.openURL("https://kopia.ink/privacy")}
        />
        <Text style={styles.detail}>KOPIA {Constants.expoConfig?.version}</Text>
      </View>
    </View>
  );
}

function Setting({
  label,
  detail,
  value,
  disabled,
  onValueChange,
}: {
  label: string;
  detail: string;
  value: boolean;
  disabled: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.setting}>
      <View style={styles.fill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={detail}
        disabled={disabled}
        value={value}
        onValueChange={onValueChange}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  settings: { gap: 18 },
  identity: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  initials: { backgroundColor: colors.marker, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: fonts.semibold, fontSize: 20, color: colors.ink },
  fields: { gap: 8 },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 44,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.ink,
  },
  section: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 16, gap: 12 },
  heading: { fontFamily: fonts.semibold, fontSize: 16, color: colors.ink },
  setting: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: 12 },
  fill: { flex: 1 },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.ink },
  detail: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, color: colors.muted },
  error: { color: colors.error },
});
