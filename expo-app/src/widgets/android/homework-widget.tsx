import { FlexWidget, TextWidget } from "react-native-android-widget";
import { colors } from "@/theme/tokens";
import { WIDGET_DEEP_LINKS, type HomeworkWidgetData } from "@/widgets/types";

export function AndroidHomeworkWidget(props: HomeworkWidgetData) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: WIDGET_DEEP_LINKS.homework }}
      style={{
        height: "match_parent",
        width: "match_parent",
        flexDirection: "column",
        justifyContent: "flex-start",
        backgroundColor: colors.surface,
        borderRadius: 20,
        borderWidth: 1.25,
        borderColor: colors.line,
        padding: 16,
      }}
    >
      <TextWidget text="Homework due" style={{ color: colors.muted, fontSize: 11 }} />
      <TextWidget
        text={props.title}
        style={{ color: colors.ink, fontSize: 16, fontWeight: "600", marginTop: 4 }}
        maxLines={2}
        truncate="END"
      />
      <TextWidget text={props.due} style={{ color: colors.blue, fontSize: 13, fontWeight: "600", marginTop: 4 }} />
    </FlexWidget>
  );
}
