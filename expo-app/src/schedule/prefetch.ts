import type { FetchQueryOptions, QueryClient, QueryKey } from "@tanstack/react-query";

/** Stop scheduling obsolete work after navigation, but retain completed weeks. */
export async function prefetchScheduleWindow<T, Key extends QueryKey>(
  client: QueryClient,
  weeks: Date[],
  options: (week: Date) => FetchQueryOptions<T, Error, T, Key>,
  isCurrent: () => boolean,
): Promise<void> {
  for (const week of weeks) {
    if (!isCurrent()) return;
    try {
      // fetchQuery deduplicates an in-flight visible request and skips fresh data.
      await client.fetchQuery(options(week));
    } catch {
      // Background failure must not replace the visible week's content. Resume
      // on the next navigation/reconnect instead of repeatedly hitting upstream.
      return;
    }
  }
}
