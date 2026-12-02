import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { scheduleWeekWindow, addDays, endOfWeek } from "../src/utils/dates.ts";
import { prefetchScheduleWindow } from "../src/schedule/prefetch.ts";

process.env.TZ = "Europe/Berlin";
const date = new Date(2026, 9, 25); // Sunday when clocks change.
const key = (week) => ["schedule", week.toISOString()];
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });

test("five whole weeks cover fourteen days either side, including daylight saving", () => {
  const weeks = scheduleWeekWindow(date);
  assert.equal(weeks.length, 5);
  assert.ok(weeks.every((week) => week.getDay() === 1 && week.getHours() === 0));
  assert.ok(Math.min(...weeks.map(Number)) <= addDays(date, -14).getTime());
  assert.ok(Math.max(...weeks.map((week) => +endOfWeek(week))) >= addDays(date, 14).getTime());
  assert.deepEqual(scheduleWeekWindow(addDays(date, -1)), weeks);
});

test("reuses prefetched weeks and only loads the newly exposed edge after navigation", async () => {
  const cache = client();
  const loaded = [];
  const options = (week) => ({
    queryKey: key(week),
    staleTime: 300000,
    queryFn: async () => {
      loaded.push(+week);
      return [];
    },
  });
  const weeks = scheduleWeekWindow(date);
  await prefetchScheduleWindow(cache, weeks, options, () => true);
  assert.deepEqual(loaded, weeks.map(Number));
  await cache.fetchQuery(options(weeks[1])); // Selecting an already cached week.
  assert.equal(loaded.length, 5);
  await prefetchScheduleWindow(cache, scheduleWeekWindow(addDays(date, 7)), options, () => true);
  assert.equal(loaded.length, 6);
  cache.clear();
});

test("deduplicates the visible request and stops obsolete queued work after a date jump", async () => {
  const cache = client();
  let finish;
  let current = true;
  let calls = 0;
  const weeks = scheduleWeekWindow(date);
  const options = (week) => ({
    queryKey: key(week),
    staleTime: 300000,
    queryFn: () => {
      calls++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  const visible = cache.fetchQuery(options(weeks[0]));
  const warming = prefetchScheduleWindow(cache, weeks, options, () => current);
  assert.equal(calls, 1);
  current = false;
  finish([]);
  await Promise.all([visible, warming]);
  assert.equal(calls, 1);
  assert.deepEqual(cache.getQueryData(key(weeks[0])), []);
  cache.clear();
});

test("background errors preserve the visible cache and stop the remaining queue", async () => {
  const cache = client();
  const weeks = scheduleWeekWindow(date);
  cache.setQueryData(key(weeks[0]), [{ title: "Already loaded" }]);
  let calls = 0;
  await prefetchScheduleWindow(
    cache,
    weeks,
    (week) => ({
      queryKey: key(week),
      staleTime: 300000,
      queryFn: async () => {
        calls++;
        throw new Error("Offline");
      },
    }),
    () => true,
  );
  assert.equal(calls, 1);
  assert.equal(cache.getQueryData(key(weeks[0]))[0].title, "Already loaded");
  cache.clear();
});
