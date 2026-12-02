import { Text, VStack } from "@expo/ui/swift-ui";
import { containerBackground, font, foregroundStyle, lineLimit, padding, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget } from "expo-widgets";
import type { HomeworkWidgetData } from "@/widgets/types";

const HomeworkWidgetLayout = (props: HomeworkWidgetData) => {
  "widget";
  const ink = "#111C33";
  const muted = "#5B6B82";
  const blue = "#2F6BFF";
  return (
    <VStack
      alignment="leading"
      modifiers={[
        padding({ all: 16 }),
        widgetURL("campusplus://study?view=homework"),
        containerBackground("#FFFFFF", "widget"),
      ]}
      spacing={4}
    >
      <Text modifiers={[font({ size: 12, weight: "medium" }), foregroundStyle(muted)]}>Homework due</Text>
      <Text modifiers={[font({ size: 17, weight: "semibold" }), foregroundStyle(ink), lineLimit(2)]}>
        {props.title}
      </Text>
      <Text modifiers={[font({ size: 14, weight: "semibold" }), foregroundStyle(blue)]}>{props.due}</Text>
    </VStack>
  );
};

const HomeworkWidget = createWidget<HomeworkWidgetData>("HomeworkWidget", HomeworkWidgetLayout);
export default HomeworkWidget;
