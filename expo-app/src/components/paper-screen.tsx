import { Platform, ScrollView, StyleSheet, type ScrollViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "@/theme/tokens";

type PaperScreenProps = ScrollViewProps & { layout?: "tab" | "section" };

export function PaperScreen({ contentContainerStyle, layout, ...props }: PaperScreenProps) {
  const { top, left, right } = useSafeAreaInsets();
  const tab = layout === "tab";
  return (
    <ScrollView
      contentInsetAdjustmentBehavior={layout === "section" ? "never" : "automatic"}
      keyboardShouldPersistTaps="handled"
      style={styles.screen}
      contentContainerStyle={[
        layout ? styles.section : styles.defaultContent,
        tab && {
          paddingTop: spacing.screenTop + (Platform.OS === "android" ? top : 0),
          ...(Platform.OS === "android"
            ? { paddingLeft: spacing.screenGutter + left, paddingRight: spacing.screenGutter + right }
            : {}),
        },
        contentContainerStyle,
      ]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  defaultContent: { flexGrow: 1, paddingHorizontal: spacing.page, paddingTop: 16, paddingBottom: 32 },
  section: {
    flexGrow: 1,
    paddingHorizontal: spacing.screenGutter,
    paddingTop: 8,
    paddingBottom: spacing.screenGutter,
    gap: spacing.sectionGap,
  },
});
