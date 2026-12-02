import { FlexWidget, TextWidget } from "react-native-android-widget";
import { colors } from "@/theme/tokens";
import { WIDGET_DEEP_LINKS, type BalanceWidgetData } from "@/widgets/types";

export function AndroidBalanceWidget(props: BalanceWidgetData) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: WIDGET_DEEP_LINKS.balance }}
      style={{
        height: "match_parent",
        width: "match_parent",
        flexDirection: "column",
        alignItems: "flex-start",
        justifyContent: "flex-start",
        backgroundColor: colors.surface,
        borderRadius: 20,
        borderWidth: 1.5,
        borderColor: colors.blue,
        padding: 16,
      }}
    >
      <TextWidget text="Printer balance" style={{ color: colors.muted, fontSize: 12 }} />
      <TextWidget
        text={props.hidden ? "Hidden" : props.amount}
        style={{ color: colors.ink, fontSize: 28, fontWeight: "600", marginTop: 4 }}
      />
      <TextWidget text={props.label} style={{ color: colors.muted, fontSize: 11, marginTop: 2, marginBottom: 10 }} />
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: "campusplus://scan" }}
        style={{ backgroundColor: colors.marker, borderRadius: 999, paddingVertical: 9, paddingHorizontal: 16 }}
      >
        <TextWidget text="Scan & pay" style={{ color: colors.ink, fontSize: 13, fontWeight: "600" }} />
      </FlexWidget>
    </FlexWidget>
  );
}
