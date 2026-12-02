import { FlexWidget, TextWidget } from "react-native-android-widget";
import { colors } from "@/theme/tokens";
import { WIDGET_DEEP_LINKS, type FoodWidgetData } from "@/widgets/types";

export function AndroidFoodWidget(props: FoodWidgetData) {
  const rows = props.rows.slice(0, 2);
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: WIDGET_DEEP_LINKS.food }}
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
      <TextWidget text="Next meal" style={{ color: colors.muted, fontSize: 11, marginBottom: 8 }} />
      {rows.length === 0 ? (
        <TextWidget text="No upcoming menu published" style={{ color: colors.muted, fontSize: 13 }} />
      ) : (
        rows.map((row, index) => (
          <FlexWidget
            key={`${row.venue}-${index}`}
            style={{ width: "match_parent", flexDirection: "column", marginBottom: index === rows.length - 1 ? 0 : 8 }}
          >
            <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
              <TextWidget text={row.venue} style={{ color: colors.blue, fontSize: 11, fontWeight: "600", width: 34 }} />
              <FlexWidget style={{ flex: 1 }}>
                <TextWidget text={row.title} style={{ color: colors.ink, fontSize: 13 }} maxLines={1} truncate="END" />
              </FlexWidget>
              <TextWidget text={row.price} style={{ color: colors.ink, fontSize: 13, fontWeight: "600" }} />
            </FlexWidget>
            <TextWidget text={row.when} style={{ color: colors.muted, fontSize: 10, marginTop: 2 }} />
          </FlexWidget>
        ))
      )}
    </FlexWidget>
  );
}
