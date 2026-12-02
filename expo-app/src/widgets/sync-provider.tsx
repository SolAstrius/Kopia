import { useEffect, useMemo } from "react";
import { Platform } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { requestWidgetUpdate } from "react-native-android-widget";
import { campusNetApi } from "@/api/client";
import { useSession } from "@/auth/use-session";
import { useSchedule } from "@/schedule/schedule-provider";
import { useHomework } from "@/homework/use-homework";
import { useSecanda } from "@/secanda/use-secanda";
import { useProfile } from "@/profile/profile-provider";
import { actualTransitDate, nearestTransit, transitDisplayDestination, transitDue } from "@/campus/transit-model";
import { nextDiningPreview } from "@/campus/home-menu";
import { formatTime } from "@/utils/dates";
import { formatMoney, relativeDay, relativeDue } from "@/utils/format";
import { clearWidgetData, writeWidgetData } from "@/widgets/store";
import { renderAndroidWidget, type AndroidWidgetName } from "@/widgets/android/render";
import type { WidgetData } from "@/widgets/types";

// `@/widgets/ios` pulls in @expo/ui/swift-ui, which touches native view
// managers at module-evaluation time. Requiring it only on iOS keeps web
// (including static export SSR) and Android from ever loading it.
function iosWidgets(): typeof import("@/widgets/ios") | null {
  if (Platform.OS !== "ios") return null;
  return require("@/widgets/ios") as typeof import("@/widgets/ios");
}

const ANDROID_WIDGET_NAME_BY_KEY: Record<keyof WidgetData, AndroidWidgetName> = {
  balance: "BalanceWidget",
  lecture: "LectureWidget",
  transport: "TransportWidget",
  food: "FoodWidget",
  homework: "HomeworkWidget",
};

function pushWidgetUpdate(patch: WidgetData) {
  const merged = writeWidgetData(patch);
  const ios = iosWidgets();
  if (ios) {
    if (patch.balance) ios.BalanceWidget.updateSnapshot(merged.balance!);
    if (patch.lecture) ios.LectureWidget.updateSnapshot(merged.lecture!);
    if (patch.transport) ios.TransportWidget.updateSnapshot(merged.transport!);
    if (patch.food) ios.FoodWidget.updateSnapshot(merged.food!);
    if (patch.homework) ios.HomeworkWidget.updateSnapshot(merged.homework!);
    return;
  }
  if (Platform.OS !== "android") return;
  for (const key of Object.keys(patch) as Array<keyof WidgetData>) {
    const name = ANDROID_WIDGET_NAME_BY_KEY[key];
    void requestWidgetUpdate({ widgetName: name, renderWidget: () => renderAndroidWidget(name, merged) });
  }
}

const SIGNED_OUT_TEXT = "Sign in to KOPIA";

function clearWidgets(keys: Array<keyof WidgetData>) {
  const cleared = clearWidgetData(keys);
  const ios = iosWidgets();
  if (ios) {
    if (keys.includes("balance"))
      ios.BalanceWidget.updateSnapshot({ amount: "—", label: SIGNED_OUT_TEXT, hidden: false });
    if (keys.includes("lecture"))
      ios.LectureWidget.updateSnapshot({ day: "", time: "", title: SIGNED_OUT_TEXT, detail: "" });
    if (keys.includes("homework")) ios.HomeworkWidget.updateSnapshot({ title: SIGNED_OUT_TEXT, due: "" });
    return;
  }
  if (Platform.OS !== "android") return;
  for (const key of keys) {
    const name = ANDROID_WIDGET_NAME_BY_KEY[key];
    void requestWidgetUpdate({ widgetName: name, renderWidget: () => renderAndroidWidget(name, cleared) });
  }
}

/** Mounted once near the app root; keeps home-screen widgets in sync with live data. */
export function WidgetSyncProvider() {
  const { sessionToken, isBootstrapping } = useSession();
  const secanda = useSecanda();
  const { query: scheduleQuery } = useSchedule();
  const { query: homeworkQuery } = useHomework(0, 2);
  const { profile } = useProfile();

  useEffect(() => {
    if (isBootstrapping || sessionToken) return;
    clearWidgets(["lecture", "homework"]);
  }, [isBootstrapping, sessionToken]);

  useEffect(() => {
    if (secanda.isRestoring || secanda.session) return;
    clearWidgets(["balance"]);
  }, [secanda.isRestoring, secanda.session]);
  const transitQuery = useQuery({
    queryKey: ["transit", "all"],
    queryFn: async () => (await campusNetApi.transit()).data,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const diningQuery = useQuery({
    queryKey: ["dining"],
    queryFn: async () => (await campusNetApi.dining()).data,
    staleTime: 10 * 60_000,
  });

  const account =
    secanda.wallet?.accounts.find((item) => item.id === secanda.wallet?.selectedAccountId) ??
    secanda.wallet?.accounts[0];
  useEffect(() => {
    if (!account) return;
    pushWidgetUpdate({
      balance: {
        amount: formatMoney(account.balance, account.currency),
        label: "printer balance",
        hidden: profile.hideBalance ?? false,
      },
    });
  }, [account, profile.hideBalance]);

  const nextClass = useMemo(
    () =>
      (scheduleQuery.data ?? [])
        .filter((event) => new Date(event.startsAt).getTime() >= Date.now())
        .sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime())[0],
    [scheduleQuery.data],
  );
  useEffect(() => {
    if (scheduleQuery.data === undefined) return;
    if (!nextClass) {
      pushWidgetUpdate({
        lecture: { day: "", time: "", title: "No upcoming lectures", detail: "Open Schedule to view your timetable" },
      });
      return;
    }
    const classDate = new Date(nextClass.startsAt);
    pushWidgetUpdate({
      lecture: {
        day: relativeDay(classDate),
        time: formatTime(nextClass.startsAt),
        title: nextClass.title,
        detail: [nextClass.location, nextClass.lecturer].filter(Boolean).join(" · ") || "Room not listed",
      },
    });
  }, [nextClass, scheduleQuery.data]);

  const rideRows = useMemo(() => {
    const departures = transitQuery.data?.departures ?? [];
    const bus = nearestTransit(departures, "Bus", 4);
    const train = nearestTransit(departures, "Train", 4);
    return [...bus, ...train]
      .sort((left, right) => actualTransitDate(left).getTime() - actualTransitDate(right).getTime())
      .slice(0, 4);
  }, [transitQuery.data?.departures]);
  useEffect(() => {
    if (!transitQuery.data) return;
    pushWidgetUpdate({
      transport: {
        mode: "Bus · RS1",
        rows: rideRows.map((row) => ({
          line: row.line,
          destination: transitDisplayDestination(row),
          due: transitDue(row),
        })),
      },
    });
  }, [transitQuery.data, rideRows]);

  const menuC3 = nextDiningPreview(diningQuery.data, "College 3");
  const menuNord = nextDiningPreview(diningQuery.data, "Nordmetall");
  useEffect(() => {
    if (diningQuery.data === undefined) return;
    const rows = [
      menuC3?.rows[0]
        ? { venue: "C3", title: menuC3.rows[0].title, price: menuC3.rows[0].price, when: menuC3.hours ?? "" }
        : null,
      menuNord?.rows[0]
        ? { venue: "Nord", title: menuNord.rows[0].title, price: menuNord.rows[0].price, when: menuNord.hours ?? "" }
        : null,
    ].filter((row): row is NonNullable<typeof row> => row !== null);
    pushWidgetUpdate({ food: { rows } });
  }, [menuC3, menuNord, diningQuery.data]);

  const nextHomework = useMemo(
    () =>
      (homeworkQuery.data ?? [])
        .filter((item) => Date.parse(item.dueAt) >= Date.now())
        .sort((left, right) => left.dueAt.localeCompare(right.dueAt))[0],
    [homeworkQuery.data],
  );
  useEffect(() => {
    if (homeworkQuery.data === undefined) return;
    if (!nextHomework) {
      pushWidgetUpdate({
        homework: {
          title: homeworkQuery.sourceErrors.length ? "Homework is unavailable" : "Nothing due soon",
          due: "",
        },
      });
      return;
    }
    pushWidgetUpdate({
      homework: {
        title: [nextHomework.course, nextHomework.title].filter(Boolean).join(" · "),
        due: relativeDue(nextHomework.dueAt),
      },
    });
  }, [nextHomework, homeworkQuery.data, homeworkQuery.sourceErrors.length]);

  return null;
}
