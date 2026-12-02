import { useState } from "react";
import {
  Pressable,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { SketchFrame, SketchUnderline } from "@/components/drawably-native";
import { colors, fonts, radii, spacing } from "@/theme/tokens";

export function Highlighter({
  children,
  seed = 101,
  style,
}: {
  children: React.ReactNode;
  seed?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 1 }, style]}>
      <SketchFrame fill={colors.marker} inset={0} radius={6} seed={seed} stroke="none" treatment="hatch" />
      {children}
    </View>
  );
}

export function AvatarCircle({ initials, seed = 83, size = 40 }: { initials: string; seed?: number; size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <SketchFrame fill={colors.marker} seed={seed} shape="circle" treatment="scribble" />
      <Text selectable style={{ color: colors.ink, fontFamily: fonts.semibold, fontSize: size * 0.31 }}>
        {initials}
      </Text>
    </View>
  );
}

export function SketchChip({
  active,
  label,
  onPress,
  seed = 17,
  style,
}: {
  active: boolean;
  label: string;
  onPress: NonNullable<PressableProps["onPress"]>;
  seed?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: spacing.touchTarget,
          minWidth: spacing.touchTarget,
          paddingHorizontal: 12,
          paddingVertical: 6,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radii.button,
          backgroundColor: active
            ? pressed
              ? colors.marker
              : colors.blueWash
            : pressed
              ? colors.divider
              : colors.surface,
        },
        style,
      ]}
    >
      <SketchFrame
        radius={radii.button - 2}
        seed={seed}
        stroke={active ? colors.blue : colors.line}
        strokeWidth={active ? 1.5 : 1.2}
        fill={colors.marker}
        fillOpacity={0.8}
        treatment={active ? "scribble" : "outline"}
      />
      <Text
        style={{
          color: active ? colors.bluePressed : colors.muted,
          fontFamily: active ? fonts.semibold : fonts.medium,
          fontSize: 14,
          lineHeight: 19,
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function SketchField({
  label,
  accented = false,
  inputRef,
  focusedColor = colors.blue,
  ...inputProps
}: TextInputProps & { label: string; accented?: boolean; focusedColor?: string; inputRef?: React.Ref<TextInput> }) {
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <Text selectable style={{ color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5 }}>
        {label}
      </Text>
      <TextInput
        ref={inputRef}
        {...inputProps}
        onBlur={(event) => {
          setFocused(false);
          inputProps.onBlur?.(event);
        }}
        onFocus={(event) => {
          setFocused(true);
          inputProps.onFocus?.(event);
        }}
        placeholderTextColor={colors.muted}
        style={[
          { color: colors.ink, fontFamily: fonts.regular, fontSize: 17, paddingHorizontal: 0, paddingVertical: 10 },
          inputProps.style,
        ]}
      />
      <SketchUnderline color={focused || accented ? focusedColor : colors.line} seed={focused || accented ? 43 : 71} />
    </View>
  );
}

export function SketchCard({
  children,
  seed,
  style,
  highlighted = false,
}: {
  children: React.ReactNode;
  seed: number;
  style?: StyleProp<ViewStyle>;
  highlighted?: boolean;
}) {
  return (
    <View style={[{ position: "relative" }, style]}>
      <SketchFrame
        fill={colors.marker}
        radius={20}
        inset={4}
        seed={seed}
        stroke={highlighted ? colors.blue : colors.line}
        strokeWidth={highlighted ? 1.35 : 1.2}
        treatment={highlighted ? "scribble" : "outline"}
      />
      {children}
    </View>
  );
}
