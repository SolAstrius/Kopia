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
import type { FoodWidgetData } from "@/widgets/types";

const FoodWidgetLayout = (props: FoodWidgetData, environment: WidgetEnvironment) => {
  "widget";
  const ink = "#111C33";
  const muted = "#5B6B82";
  const blue = "#2F6BFF";
  const rowCount = environment.widgetFamily === "systemLarge" ? 2 : 1;
  const rows = props.rows.slice(0, rowCount);
  return (
    <VStack
      alignment="leading"
      modifiers={[
        padding({ all: 16 }),
        frame({ maxWidth: 400, maxHeight: 400, alignment: "topLeading" }),
        widgetURL("campusplus://campus-resource?id=food"),
        containerBackground("#FFFFFF", "widget"),
      ]}
      spacing={10}
    >
      <Text modifiers={[font({ size: 12, weight: "medium" }), foregroundStyle(muted)]}>Next meal</Text>
      {rows.length === 0 ? (
        <Text modifiers={[font({ size: 14, weight: "regular" }), foregroundStyle(muted)]}>
          No upcoming menu published
        </Text>
      ) : (
        rows.map((row, index) => (
          <VStack key={`${row.venue}-${index}`} alignment="leading" spacing={2}>
            <HStack alignment="firstTextBaseline" spacing={8}>
              <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle(blue)]}>{row.venue}</Text>
              <Text modifiers={[font({ size: 14, weight: "medium" }), foregroundStyle(ink), lineLimit(1)]}>
                {row.title}
              </Text>
              <Spacer />
              <Text modifiers={[font({ size: 14, weight: "semibold" }), foregroundStyle(ink)]}>{row.price}</Text>
            </HStack>
            <Text modifiers={[font({ size: 11, weight: "regular" }), foregroundStyle(muted)]}>{row.when}</Text>
          </VStack>
        ))
      )}
    </VStack>
  );
};

const FoodWidget = createWidget<FoodWidgetData>("FoodWidget", FoodWidgetLayout);
export default FoodWidget;
