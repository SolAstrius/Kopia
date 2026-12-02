import { isCampusNetUnavailable } from "@/api/campusnet-availability";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { queryOptions, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ApiError, campusNetApi } from "@/api/client";
import type { ScheduleEvent } from "@/api/types";
import { academicKey } from "@/cache/academic-cache";
import { useAcademicCache } from "@/cache/academic-cache-provider";
import { useSession } from "@/auth/use-session";
import { prefetchScheduleWindow } from "@/schedule/prefetch";
import { endOfWeek, sameDay, scheduleWeekWindow, startOfDay, startOfWeek } from "@/utils/dates";

const STALE_TIME = 5 * 60_000;
const ScheduleContext = createContext<{
  selectedDate: Date;
  selectDate: (date: Date | ((previous: Date) => Date)) => void;
  query: UseQueryResult<ScheduleEvent[], Error>;
} | null>(null);

/** Mounted above the tabs, so warming the cache continues off the Study screen. */
export function ScheduleProvider({ children }: { children: React.ReactNode }) {
  const { sessionToken, isBootstrapping, rotateSession, signOut } = useSession();
  const client = useQueryClient();
  const [selectedDate, selectDate] = useState(() => startOfDay(new Date()));
  const [appActive, setAppActive] = useState(AppState.currentState !== "background");
  const lastToday = useRef(startOfDay(new Date()));
  const weekTime = startOfWeek(selectedDate).getTime();
  const { owner, ready } = useAcademicCache();
  const optionsForWeek = useCallback(
    (week: Date) =>
      queryOptions({
        queryKey: academicKey(owner, "schedule", week.toISOString()),
        queryFn: async ({ signal }) => {
          const envelope = await campusNetApi.schedule(sessionToken!, week, endOfWeek(week), signal);
          // Cancellation on sign-out must never restore an old session.
          if (signal.aborted) throw new Error("Schedule request cancelled.");
          await rotateSession(envelope.sessionToken);
          return envelope.data;
        },
        staleTime: STALE_TIME,
        gcTime: 24 * 60 * 60_000,
        refetchOnMount: "always",
        retry: (attempt: number, error: Error) =>
          !(error instanceof ApiError && error.status === 401) && !isCampusNetUnavailable(error) && attempt < 1,
      }),
    [owner, rotateSession, sessionToken],
  );

  const query = useQuery({
    ...optionsForWeek(new Date(weekTime)),
    enabled: Boolean(sessionToken) && ready && !isBootstrapping && appActive,
  });

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) void signOut();
  }, [query.error, signOut]);

  useEffect(() => {
    if (!ready || !sessionToken || isBootstrapping || !appActive || !query.isSuccess) return;
    let current = true;
    void prefetchScheduleWindow(client, scheduleWeekWindow(new Date(weekTime)), optionsForWeek, () => current);
    return () => {
      current = false;
    };
  }, [
    ready,
    appActive,
    client,
    isBootstrapping,
    optionsForWeek,
    query.isSuccess,
    query.dataUpdatedAt,
    sessionToken,
    weekTime,
  ]);

  useEffect(() => {
    const followToday = () => {
      const today = startOfDay(new Date());
      const previousToday = lastToday.current;
      lastToday.current = today;
      if (!sameDay(today, previousToday)) {
        selectDate((date) => (sameDay(date, previousToday) ? today : date));
      }
    };
    const subscription = AppState.addEventListener("change", (state) => {
      setAppActive(state === "active");
      if (state === "active") followToday();
    });
    const timer = setInterval(followToday, 60_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, []);

  const value = useMemo(() => ({ selectedDate, selectDate, query }), [selectedDate, query]);
  return <ScheduleContext.Provider value={value}>{children}</ScheduleContext.Provider>;
}

export function useSchedule() {
  const context = use(ScheduleContext);
  if (!context) throw new Error("useSchedule must be used inside ScheduleProvider.");
  return context;
}
