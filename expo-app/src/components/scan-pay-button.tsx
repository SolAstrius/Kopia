import type { PressableProps, StyleProp, ViewStyle } from "react-native";
import { DrawnButton } from "@/components/drawn-button";

export function ScanPayButton({
  onPress,
  style,
}: {
  onPress: PressableProps["onPress"];
  style?: StyleProp<ViewStyle>;
}) {
  return <DrawnButton accessibilityLabel="Scan and pay" label="Scan & pay" onPress={onPress} style={style} />;
}
