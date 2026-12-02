import { FlexWidget, TextWidget } from "react-native-android-widget";
import { colors } from "@/theme/tokens";
import { WIDGET_DEEP_LINKS, type TransportWidgetData } from "@/widgets/types";

export function AndroidTransportWidget(props: TransportWidgetData) {
  const rows = props.rows.slice(0, 3);
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: WIDGET_DEEP_LINKS.transport }}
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
      <TextWidget
        text={`Leaving campus · ${props.mode}`}
        style={{ color: colors.muted, fontSize: 11, marginBottom: 6 }}
      />
      {rows.length === 0 ? (
        <TextWidget text="No upcoming departures" style={{ color: colors.muted, fontSize: 13 }} />
      ) : (
        rows.map((row, index) => (
          <FlexWidget
            key={`${row.line}-${index}`}
            style={{
              width: "match_parent",
              flexDirection: "row",
              alignItems: "center",
              marginBottom: index === rows.length - 1 ? 0 : 6,
            }}
          >
            <TextWidget text={row.line} style={{ color: colors.ink, fontSize: 13, fontWeight: "600", width: 44 }} />
            <FlexWidget style={{ flex: 1 }}>
              <TextWidget
                text={row.destination}
                style={{ color: colors.ink, fontSize: 13 }}
                maxLines={1}
                truncate="END"
              />
            </FlexWidget>
            <TextWidget text={row.due} style={{ color: colors.ink, fontSize: 13, fontWeight: "600" }} />
          </FlexWidget>
        ))
      )}
    </FlexWidget>
  );
}
