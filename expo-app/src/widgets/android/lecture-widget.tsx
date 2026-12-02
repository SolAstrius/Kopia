import { FlexWidget, TextWidget } from "react-native-android-widget";
import { colors } from "@/theme/tokens";
import { WIDGET_DEEP_LINKS, type LectureWidgetData } from "@/widgets/types";

export function AndroidLectureWidget(props: LectureWidgetData) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: WIDGET_DEEP_LINKS.lecture }}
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
      <TextWidget text={`Next lecture · ${props.day}`} style={{ color: colors.muted, fontSize: 11 }} />
      <TextWidget text={props.time} style={{ color: colors.blue, fontSize: 18, fontWeight: "600", marginTop: 4 }} />
      <TextWidget
        text={props.title}
        style={{ color: colors.ink, fontSize: 15, fontWeight: "600", marginTop: 2 }}
        maxLines={2}
        truncate="END"
      />
      <TextWidget
        text={props.detail}
        style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}
        maxLines={1}
        truncate="END"
      />
    </FlexWidget>
  );
}
