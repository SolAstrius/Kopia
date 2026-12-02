import { Pressable, Text, View } from "react-native";
import { SketchFrame } from "@/components/drawably-native";
import { ScreenHeading } from "@/components/screen-heading";
import { colors, fonts, spacing } from "@/theme/tokens";

export type CampusHeaderAction = { label: string; glyph: string; onPress: () => void };

export function CampusPageHeader({
  title,
  subtitle,
  onBack,
  action,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  action?: CampusHeaderAction;
}) {
  return (
    <View style={styles.header}>
      <ScreenHeading
        title={title}
        subtitle={subtitle}
        compact
        leading={<HeaderButton label="Back" glyph="‹" onPress={onBack} back />}
        action={action ? <HeaderButton {...action} /> : undefined}
      />
    </View>
  );
}

function HeaderButton({ label, glyph, onPress, back }: CampusHeaderAction & { back?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.iconButton}>
      <SketchFrame shape="circle" inset={5} seed={back ? 1801 : 1847} stroke={colors.lineStrong} strokeWidth={1.15} />
      <Text style={back ? styles.backGlyph : styles.actionGlyph}>{glyph}</Text>
    </Pressable>
  );
}

const styles = {
  header: { paddingHorizontal: spacing.screenGutter, paddingTop: 8, paddingBottom: 8 },
  iconButton: {
    width: spacing.touchTarget,
    height: spacing.touchTarget,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    position: "relative" as const,
  },
  backGlyph: { color: colors.ink, fontSize: 28, lineHeight: 32 },
  actionGlyph: { color: colors.blue, fontFamily: fonts.medium, fontSize: 20, lineHeight: 23 },
};
