import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, Pressable, View, useWindowDimensions } from "react-native";
import type { CampusCardLayout } from "@/secanda/types";

const CARD_ASPECT = 800 / 511;

function ValidationStamp({ valid }: { valid: boolean }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        inset: 0,
        borderRadius: 16,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View style={{ position: "absolute", inset: 0, backgroundColor: valid ? "#13984B" : "#D73C3C", opacity: 0.4 }} />
      <View
        style={{
          width: 68,
          height: 68,
          borderRadius: 34,
          backgroundColor: "white",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Animated.Text style={{ fontSize: 46, color: valid ? "#13984B" : "#D73C3C" }}>
          {valid ? "✓" : "×"}
        </Animated.Text>
      </View>
    </View>
  );
}

export function OriginalCampusCard({ layout, validation }: { layout: CampusCardLayout; validation?: boolean }) {
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.min(windowWidth - 30, 560),
    cardHeight = cardWidth / CARD_ASPECT;
  const [back, setBack] = useState(false);
  const turn = useRef(new Animated.Value(0)).current;
  const reduceMotion = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      reduceMotion.current = value;
    });
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      reduceMotion.current = value;
    });
    return () => listener.remove();
  }, []);
  const first = layout.front ?? layout.back;
  if (!first) return null;
  const flip = () => {
    const next = !back;
    setBack(next);
    if (reduceMotion.current) {
      turn.setValue(next ? 1 : 0);
      return;
    }
    Animated.timing(turn, {
      toValue: next ? 1 : 0,
      duration: 300,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: true,
    }).start();
  };
  const canFlip = !!layout.front && !!layout.back;
  const faceStyle = {
    position: "absolute" as const,
    width: cardWidth,
    height: cardHeight,
    backfaceVisibility: "hidden" as const,
    borderRadius: 16,
    overflow: "hidden" as const,
  };
  return (
    <View
      style={{
        width: cardWidth,
        height: cardHeight,
        alignSelf: "center",
        borderRadius: 16,
        backgroundColor: "white",
        shadowColor: "#18233A",
        shadowOpacity: 0.16,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 4,
      }}
    >
      <Pressable
        onPress={canFlip ? flip : undefined}
        accessibilityRole={canFlip ? "button" : "image"}
        accessibilityLabel={canFlip ? `Campus card, ${back ? "back" : "front"}. Tap to flip.` : "Campus card"}
        style={{ width: cardWidth, height: cardHeight, borderRadius: 16, overflow: "hidden", backgroundColor: "white" }}
      >
        <Animated.View
          style={[
            faceStyle,
            { transform: [{ rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] }) }] },
          ]}
        >
          <Image
            source={{ uri: first.uri }}
            resizeMode="cover"
            style={{ width: cardWidth, height: cardHeight }}
            accessibilityIgnoresInvertColors
          />
          {validation !== undefined ? <ValidationStamp valid={validation} /> : null}
        </Animated.View>
        {!!layout.front && !!layout.back ? (
          <Animated.View
            style={[
              faceStyle,
              { transform: [{ rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: ["180deg", "360deg"] }) }] },
            ]}
          >
            <Image
              source={{ uri: layout.back!.uri }}
              resizeMode="cover"
              style={{ width: cardWidth, height: cardHeight }}
              accessibilityIgnoresInvertColors
            />
            {validation !== undefined ? <ValidationStamp valid={validation} /> : null}
          </Animated.View>
        ) : null}
      </Pressable>
    </View>
  );
}
