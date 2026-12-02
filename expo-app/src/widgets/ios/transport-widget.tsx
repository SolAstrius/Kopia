import { HStack, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import type { TransportWidgetData } from "@/widgets/types";

const TransportWidgetLayout = (props: TransportWidgetData, environment: WidgetEnvironment) => {
  "widget";
  const ink = "#111C33";
  const muted = "#5B6B82";
  const rowCount = environment.widgetFamily === "systemSmall" ? 1 : environment.widgetFamily === "systemLarge" ? 4 : 2;
  const rows = props.rows.slice(0, rowCount);
  return (
    <VStack
      alignment="leading"
      modifiers={[
        padding({ all: 16 }),
        frame({ maxWidth: 400, maxHeight: 400, alignment: "topLeading" }),
        widgetURL("campusplus://campus-resource?id=transport"),
        containerBackground("#FFFFFF", "widget"),
      ]}
      spacing={8}
    >
      <Text modifiers={[font({ size: 12, weight: "medium" }), foregroundStyle(muted)]}>
        Leaving campus · {props.mode}
      </Text>
      {rows.length === 0 ? (
        <Text modifiers={[font({ size: 14, weight: "regular" }), foregroundStyle(muted)]}>No upcoming departures</Text>
      ) : (
        rows.map((row, index) => (
          <HStack key={`${row.line}-${index}`} alignment="center" spacing={10}>
            <Text modifiers={[font({ size: 14, weight: "semibold" }), foregroundStyle(ink)]}>{row.line}</Text>
            <Text modifiers={[font({ size: 14, weight: "regular" }), foregroundStyle(ink), lineLimit(1)]}>
              {row.destination}
            </Text>
            <Spacer />
            <Text modifiers={[font({ size: 14, weight: "semibold" }), foregroundStyle(ink)]}>{row.due}</Text>
          </HStack>
        ))
      )}
    </VStack>
  );
};

const TransportWidget = createWidget<TransportWidgetData>("TransportWidget", TransportWidgetLayout);
export default TransportWidget;
