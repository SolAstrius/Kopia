import { useId, useMemo, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from "react-native-svg";
import { roughCircle, roughLine, roughRoundedRect, scribbleFill, type RoughOptions } from "drawably";
import { colors } from "@/theme/tokens";

type Size = { width: number; height: number };
export type SketchShape = "rounded" | "circle" | "line" | "check" | "cross" | "plus" | "arrow" | "scribble";
export type SketchTreatment = "outline" | "scribble" | "hatch" | "solid";

type SketchFrameProps = {
  shape?: SketchShape;
  treatment?: SketchTreatment;
  seed?: number;
  radius?: number;
  roughness?: number;
  stroke?: string;
  strokeWidth?: number;
  fill?: string;
  fillOpacity?: number;
  opacity?: number;
  inset?: number;
  dash?: string;
  style?: StyleProp<ViewStyle>;
};

function closeEnough(left: Size, right: Size): boolean {
  return Math.abs(left.width - right.width) < 0.5 && Math.abs(left.height - right.height) < 0.5;
}

function multiLine(segments: Array<[number, number, number, number]>, options: RoughOptions): string {
  return segments
    .map(([x1, y1, x2, y2], index) => roughLine(x1, y1, x2, y2, { ...options, seed: (options.seed ?? 1) + index * 19 }))
    .join(" ");
}

function markPath(shape: SketchShape, size: Size, inset: number, options: RoughOptions): string | null {
  const { width: w, height: h } = size;
  if (shape === "line") return roughLine(inset, h / 2, w - inset, h / 2, options);
  if (shape === "check") {
    return multiLine(
      [
        [w * 0.12, h * 0.52, w * 0.4, h * 0.82],
        [w * 0.4, h * 0.82, w * 0.9, h * 0.16],
      ],
      options,
    );
  }
  if (shape === "cross") {
    return multiLine(
      [
        [w * 0.15, h * 0.15, w * 0.85, h * 0.85],
        [w * 0.85, h * 0.15, w * 0.15, h * 0.85],
      ],
      options,
    );
  }
  if (shape === "plus") {
    return multiLine(
      [
        [w * 0.5, h * 0.12, w * 0.5, h * 0.88],
        [w * 0.12, h * 0.5, w * 0.88, h * 0.5],
      ],
      options,
    );
  }
  if (shape === "arrow") {
    return multiLine(
      [
        [w * 0.1, h * 0.5, w * 0.9, h * 0.5],
        [w * 0.6, h * 0.2, w * 0.9, h * 0.5],
        [w * 0.6, h * 0.8, w * 0.9, h * 0.5],
      ],
      options,
    );
  }
  if (shape === "scribble") {
    return scribbleFill(inset, Math.max(inset, h * 0.18), Math.max(1, w - inset * 2), Math.max(1, h * 0.64), options);
  }
  return null;
}

/** Native rendering adapter for Drawably's official seeded rough geometry. */
export function SketchFrame({
  shape = "rounded",
  treatment = "outline",
  seed = 7,
  radius = 10,
  roughness = 0.85,
  stroke = colors.blue,
  strokeWidth = 1.55,
  fill = colors.marker,
  fillOpacity = 0.94,
  opacity = 1,
  inset = 3,
  dash,
  style,
}: SketchFrameProps) {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const clipId = `sketch-${useId().replace(/:/gu, "")}`;
  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    const next = { width: nativeEvent.layout.width, height: nativeEvent.layout.height };
    setSize((current) => (closeEnough(current, next) ? current : next));
  };
  const drawing = useMemo(() => {
    if (size.width <= 0 || size.height <= 0) return null;
    const options: RoughOptions = { seed, roughness, boil: 0 };
    const width = Math.max(1, size.width - inset * 2);
    const height = Math.max(1, size.height - inset * 2);
    const mark = markPath(shape, size, inset, options);
    if (mark) return { outline: mark, fillPath: null, closed: false };
    const outline =
      shape === "circle"
        ? roughCircle(size.width / 2, size.height / 2, Math.max(1, Math.min(width, height) / 2), options)
        : roughRoundedRect(inset, inset, width, height, radius, options);
    const fillPath =
      treatment === "scribble" || treatment === "hatch"
        ? scribbleFill(inset, inset, width, height, { ...options, seed: seed + 101 })
        : null;
    return { outline, fillPath, closed: true };
  }, [inset, radius, roughness, seed, shape, size, treatment]);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={onLayout}
      style={[StyleSheet.absoluteFill, style, { opacity, pointerEvents: "none" }]}
    >
      {drawing ? (
        <Svg height="100%" width="100%" viewBox={`0 0 ${size.width} ${size.height}`}>
          {drawing.closed ? (
            <Defs>
              <ClipPath id={clipId}>
                {shape === "circle" ? (
                  <Circle
                    cx={size.width / 2}
                    cy={size.height / 2}
                    r={Math.max(1, Math.min(size.width - inset * 2, size.height - inset * 2) / 2)}
                  />
                ) : (
                  <Rect
                    height={Math.max(1, size.height - inset * 2)}
                    rx={radius}
                    ry={radius}
                    width={Math.max(1, size.width - inset * 2)}
                    x={inset}
                    y={inset}
                  />
                )}
              </ClipPath>
            </Defs>
          ) : null}
          {treatment === "solid" && drawing.closed ? <Path d={drawing.outline} fill={fill} stroke="none" /> : null}
          {drawing.fillPath && drawing.closed ? (
            <G clipPath={`url(#${clipId})`}>
              <Path
                d={drawing.fillPath}
                fill="none"
                opacity={fillOpacity}
                stroke={fill}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={Math.max(1.3, strokeWidth * 0.86)}
              />
            </G>
          ) : null}
          {stroke !== "none" && treatment !== "hatch" ? (
            <Path
              d={drawing.outline}
              fill="none"
              stroke={stroke}
              strokeDasharray={dash}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={strokeWidth}
            />
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}

export function SketchUnderline({
  seed = 31,
  color = colors.blue,
  style,
}: {
  seed?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.underline, style]}>
      <SketchFrame inset={2} radius={0} seed={seed} shape="line" stroke={color} strokeWidth={1.35} />
    </View>
  );
}

const styles = StyleSheet.create({
  underline: {
    height: 8,
    position: "relative",
    width: "100%",
  },
});
