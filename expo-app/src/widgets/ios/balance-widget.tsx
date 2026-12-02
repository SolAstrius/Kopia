import { Link, Text, VStack } from "@expo/ui/swift-ui";
import {
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  padding,
  shapes,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import type { BalanceWidgetData } from "@/widgets/types";

const BalanceWidgetLayout = (props: BalanceWidgetData, environment: WidgetEnvironment) => {
  "widget";
  const ink = "#111C33";
  const muted = "#5B6B82";
  const marker = "#BBD5FF";
  const compact = environment.widgetFamily === "systemSmall";
  return (
    <VStack
      alignment="leading"
      modifiers={[
        padding({ all: 16 }),
        frame({ maxWidth: 400, maxHeight: 400, alignment: "topLeading" }),
        widgetURL("campusplus://wallet"),
        containerBackground("#FFFFFF", "widget"),
      ]}
      spacing={compact ? 4 : 8}
    >
      <Text modifiers={[font({ size: 13, weight: "regular" }), foregroundStyle(muted)]}>Printer balance</Text>
      <Text modifiers={[font({ size: compact ? 28 : 34, weight: "semibold" }), foregroundStyle(ink)]}>
        {props.hidden ? "Hidden" : props.amount}
      </Text>
      <Text modifiers={[font({ size: 12, weight: "regular" }), foregroundStyle(muted)]}>{props.label}</Text>
      {compact ? null : (
        <Link
          label="Scan & pay"
          destination="campusplus://scan"
          modifiers={[
            font({ size: 14, weight: "semibold" }),
            foregroundStyle(ink),
            padding({ horizontal: 14, vertical: 9 }),
            background(marker, shapes.capsule()),
          ]}
        />
      )}
    </VStack>
  );
};

const BalanceWidget = createWidget<BalanceWidgetData>("BalanceWidget", BalanceWidgetLayout);
export default BalanceWidget;
