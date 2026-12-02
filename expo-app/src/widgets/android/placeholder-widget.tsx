import { FlexWidget, TextWidget } from "react-native-android-widget";
import { colors } from "@/theme/tokens";

export function AndroidPlaceholderWidget() {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: "match_parent",
        width: "match_parent",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.surface,
        borderRadius: 20,
        padding: 16,
      }}
    >
      <TextWidget text="Open KOPIA to sync" style={{ color: colors.muted, fontSize: 12, textAlign: "center" }} />
    </FlexWidget>
  );
}
