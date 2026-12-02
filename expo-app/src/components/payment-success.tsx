import { useEffect, useRef } from "react";
import { Animated, AccessibilityInfo } from "react-native";
import { Check } from "@sketchyicons/react-native";
import { SketchFrame } from "@/components/drawably-native";
import { colors } from "@/theme/tokens";

export function PaymentSuccess() {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!active) return;
      if (reduced) progress.setValue(1);
      else Animated.spring(progress, { toValue: 1, speed: 16, bounciness: 7, useNativeDriver: true }).start();
    });
    return () => {
      active = false;
      progress.stopAnimation();
    };
  }, [progress]);
  return (
    <Animated.View
      accessibilityLabel="Payment successful"
      accessibilityRole="image"
      style={{
        width: 64,
        height: 64,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 14,
        opacity: progress,
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }) }],
      }}
    >
      <SketchFrame shape="circle" fill="#E5F5ED" stroke={colors.success} strokeWidth={1.7} seed={1021} />
      <Check size={36} color={colors.success} strokeWidth={2.2} />
    </Animated.View>
  );
}
