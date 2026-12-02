import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { router } from "expo-router";
import { Platform } from "react-native";
import { cacheStorage } from "@/cache/cache-storage";
import { NotificationPermissionOnce } from "./permission-once";
import { PushTokenCache } from "./push-token-cache";
const tokenCache = new PushTokenCache();
const permissionOnce = new NotificationPermissionOnce(cacheStorage);
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
export async function deviceToken(isCurrent: () => boolean): Promise<string | null> {
  // The backend currently registers APNs tokens only. Do not ask Android users
  // for a notification permission that cannot produce a usable registration.
  if (Platform.OS !== "ios") return null;
  const allowed = await permissionOnce.allowed(
    {
      get: () => Notifications.getPermissionsAsync(),
      request: () => Notifications.requestPermissionsAsync(),
    },
    isCurrent,
  );
  if (!allowed || !isCurrent()) return null;
  return tokenCache.get(async () => {
    const token = await Notifications.getDevicePushTokenAsync();
    return token.type === "ios" ? String(token.data) : null;
  });
}
// Development signing uses the APNs sandbox even for Release builds.
export const pushEnvironment =
  Constants.expoConfig?.extra?.apnsEnvironment === "production" ? "production" : "development";
export function observePush(onToken: () => void, onResults: () => void) {
  const open = () => {
    onResults();
    router.navigate("/study?view=results&section=exams");
  };
  const response = Notifications.addNotificationResponseReceivedListener((event) => {
    if (event.notification.request.content.data?.url === "campusplus://study?view=results&section=exams") open();
  });
  const received = Notifications.addNotificationReceivedListener(() => onResults());
  const token = Notifications.addPushTokenListener((value) => {
    if (value.type === "ios" && tokenCache.observe(String(value.data))) onToken();
  });
  void Notifications.getLastNotificationResponseAsync()
    .then((event) => {
      if (event?.notification.request.content.data?.url === "campusplus://study?view=results&section=exams") {
        open();
        void Notifications.clearLastNotificationResponseAsync();
      }
    })
    .catch(() => undefined);
  return () => {
    response.remove();
    received.remove();
    token.remove();
  };
}
