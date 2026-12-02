import { Text, VStack } from "@expo/ui/swift-ui";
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
import type { LectureWidgetData } from "@/widgets/types";

const LectureWidgetLayout = (props: LectureWidgetData, environment: WidgetEnvironment) => {
  "widget";
  const ink = "#111C33";
  const muted = "#5B6B82";
  const blue = "#2F6BFF";
  const compact = environment.widgetFamily === "systemSmall";
  return (
    <VStack
      alignment="leading"
      modifiers={[
        padding({ all: 16 }),
        frame({ maxWidth: 400, maxHeight: 400, alignment: "topLeading" }),
        widgetURL("campusplus://study?mode=today"),
        containerBackground("#FFFFFF", "widget"),
      ]}
      spacing={4}
    >
      <Text modifiers={[font({ size: 12, weight: "medium" }), foregroundStyle(muted)]}>Next lecture · {props.day}</Text>
      {compact ? null : (
        <Text modifiers={[font({ size: 20, weight: "semibold" }), foregroundStyle(blue)]}>{props.time}</Text>
      )}
      <Text modifiers={[font({ size: compact ? 17 : 16, weight: "semibold" }), foregroundStyle(ink), lineLimit(2)]}>
        {props.title}
      </Text>
      <Text modifiers={[font({ size: 12, weight: "regular" }), foregroundStyle(muted), lineLimit(1)]}>
        {compact ? props.time : props.detail}
      </Text>
    </VStack>
  );
};

const LectureWidget = createWidget<LectureWidgetData>("LectureWidget", LectureWidgetLayout);
export default LectureWidget;
