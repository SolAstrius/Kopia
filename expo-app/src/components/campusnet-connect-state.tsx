import { router } from "expo-router";
import { Linking, Text, View } from "react-native";
import { DrawnButton } from "@/components/drawn-button";
import { SketchFrame } from "@/components/drawably-native";
import { PaperScreen } from "@/components/paper-screen";
import { colors, fonts } from "@/theme/tokens";

const COURSE_CATALOGUE_URL =
  "https://campusnet.constructor.university/scripts/mgrqispi.dll?APPNAME=CampusNet&PRGNAME=STARTPAGE_DISPATCH&ARGUMENTS=-N000000000000001";

export function CampusNetConnectState({ feature }: { feature: string }) {
  return (
    <PaperScreen contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingVertical: 54 }}>
      <View style={{ width: 110, height: 22, marginBottom: 22 }}>
        <SketchFrame shape="scribble" seed={641} stroke={colors.blue} strokeWidth={1.7} />
      </View>
      <Text
        selectable
        style={{ color: colors.ink, fontFamily: fonts.semibold, fontSize: 31, letterSpacing: -1, lineHeight: 35 }}
      >
        Connect CampusNet to see {feature}.
      </Text>
      <DrawnButton label="Connect CampusNet" onPress={() => router.push("/login")} style={{ marginTop: 28 }} />
      <DrawnButton
        label="Browse the course catalogue"
        variant="quiet"
        onPress={() => void Linking.openURL(COURSE_CATALOGUE_URL)}
        style={{ marginTop: 8 }}
      />
    </PaperScreen>
  );
}
