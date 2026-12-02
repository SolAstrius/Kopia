import { Stack } from "expo-router";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "react-native-screens/experimental";
import { colors } from "@/theme/tokens";

export default function StudyLayout() {
  const { top, left, right } = useSafeAreaInsets();
  const stack = (
    <Stack screenOptions={{ headerShown: false, animation: "none", contentStyle: { backgroundColor: colors.paper } }} />
  );
  // The fixed header and every Study panel share the same native insets.
  if (Platform.OS === "ios") {
    return (
      <SafeAreaView
        edges={{ top: true, bottom: true, left: true, right: true }}
        style={{ backgroundColor: colors.paper }}
      >
        {stack}
      </SafeAreaView>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.paper, paddingTop: top, paddingLeft: left, paddingRight: right }}>
      {stack}
    </View>
  );
}
