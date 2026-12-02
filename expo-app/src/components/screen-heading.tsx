import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SketchFrame } from "@/components/drawably-native";
import { colors, fonts } from "@/theme/tokens";

type ScreenHeadingProps = {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  leading?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
};

export function ScreenHeading({ title, subtitle, eyebrow, leading, action, compact }: ScreenHeadingProps) {
  return (
    <View style={styles.row}>
      {leading}
      <View style={styles.copy}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <View style={styles.markedTitle}>
          <SketchFrame
            style={styles.titleMark}
            fill={colors.marker}
            stroke="none"
            treatment="hatch"
            inset={0}
            radius={4}
            seed={73}
          />
          <Text accessibilityRole="header" style={[styles.title, compact && styles.compactTitle]}>
            {title}
          </Text>
        </View>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  markedTitle: { alignSelf: "flex-start", maxWidth: "100%", paddingHorizontal: 5, marginLeft: -5 },
  titleMark: { top: "54%", bottom: 1 },
  title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 32, lineHeight: 38, letterSpacing: -1 },
  compactTitle: { fontSize: 28, lineHeight: 34, letterSpacing: -0.7 },
  subtitle: { color: colors.metaOnMarker, fontFamily: fonts.serif, fontSize: 16, lineHeight: 21 },
  eyebrow: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
});
