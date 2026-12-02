import { registerWidgetTaskHandler } from "react-native-android-widget";
import { readWidgetData } from "@/widgets/store";
import { renderAndroidWidget } from "@/widgets/android/render";

registerWidgetTaskHandler(async ({ widgetInfo, widgetAction, renderWidget }) => {
  if (widgetAction === "WIDGET_DELETED") return;
  renderWidget(renderAndroidWidget(widgetInfo.widgetName, readWidgetData()));
});
