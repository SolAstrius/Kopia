import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { campusNetApi } from "@/api/client";
import { useSession } from "@/auth/use-session";
import { startOfDay } from "@/utils/dates";

function addMonths(date: Date, months: number) {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

export function useHomework(historyMonths: number, futureMonths = 6, active = true) {
  const { sessionToken, isBootstrapping, rotateSession } = useSession();
  const range = useMemo(() => {
    const today = startOfDay(new Date());
    return { from: addMonths(today, -historyMonths), to: addMonths(today, futureMonths) };
  }, [futureMonths, historyMonths]);
  const moodleEnabled = Boolean(sessionToken) && !isBootstrapping && active;
  const moodle = useQuery({
    queryKey: ["homework", "moodle", sessionToken, historyMonths, futureMonths],
    enabled: moodleEnabled,
    queryFn: async ({ signal }) => {
      const response = await campusNetApi.homeworkMoodle(sessionToken!, range.from, range.to, signal);
      await rotateSession(response.sessionToken);
      return response.data;
    },
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const sourceErrors =
    moodleEnabled && moodle.isError
      ? [`Moodle: ${moodle.error instanceof Error ? moodle.error.message : "Could not load assignments."}`]
      : [];
  const query = {
    data: moodle.data,
    sourceErrors,
    isPending: moodleEnabled && moodle.isPending,
    isError: moodleEnabled && moodle.isError,
    isFetching: moodle.isFetching,
    error: moodle.error,
    refetch: async () => {
      if (moodleEnabled) await moodle.refetch();
    },
  };
  return { query, sessionToken };
}
