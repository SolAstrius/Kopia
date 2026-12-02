import assert from "node:assert/strict";
import test from "node:test";
import { CookieJar } from "tough-cookie";
import { CampusNetClient } from "./campusnet-client.js";
import { assertScheduleWeek, scheduleWeekStarts, scheduleWeekUrl } from "./schedule-navigation.js";

const base = "https://campusnet.constructor.university/scripts/mgrqispi.dll";
const scheduler = (date: string, direction = "", mode = "1", menu = "000056") =>
  `${base}?APPNAME=CampusNet&PRGNAME=SCHEDULER&ARGUMENTS=-N123456789012345,-N${menu},-A${date},-A${direction},-N${mode},-N000000000000000,-N0`;
const dateText = (date: Date) =>
  `${String(date.getUTCDate()).padStart(2, "0")}.${String(date.getUTCMonth() + 1).padStart(2, "0")}.${date.getUTCFullYear()}`;
function weekHtml(start: string, menu = "000056") {
  const monday = new Date(start);
  return `<a class="full-week" href="${scheduler(dateText(monday), "", "1", menu)}">Week</a>
    <table><tr><th class="time">Time</th>${Array.from({ length: 7 }, (_, i) => {
      const day = new Date(monday.getTime() + i * 86_400_000);
      return `<th class="weekday"><a href="${scheduler(dateText(day), "", "", menu)}">${dateText(day).slice(0, 6)}</a></th>`;
    }).join("")}</tr><tr><th class="time">00:00</th>
    <td class="appointment"><span class="timePeriod">00:00 - 00:15</span><a class="link">Midnight seminar</a></td>
    ${"<td></td>".repeat(6)}</tr></table>`;
}

test("selects campus weeks across UTC midnight, new year and daylight saving", () => {
  assert.deepEqual(scheduleWeekStarts("2026-09-06T22:00:00Z", "2026-09-13T21:59:59Z").map(dateText), ["07.09.2026"]);
  assert.deepEqual(scheduleWeekStarts("2025-12-28T23:00:00Z", "2026-01-11T22:59:59Z").map(dateText), [
    "29.12.2025",
    "05.01.2026",
  ]);
  assert.deepEqual(scheduleWeekStarts("2026-03-22T23:00:00Z", "2026-04-05T21:59:59Z").map(dateText), [
    "23.03.2026",
    "30.03.2026",
  ]);
  assert.deepEqual(scheduleWeekStarts(undefined, "2026-09-08T12:00:00Z").map(dateText), ["07.09.2026"]);
});

test("changes the week date while preserving live session and view arguments", () => {
  const html = `<a class="full-week" href="${scheduler("14.09.2026", "P")}">Week</a>`;
  const url = new URL(scheduleWeekUrl(html, base, new Date("2025-12-29T00:00:00Z")));
  assert.equal(
    url.searchParams.get("ARGUMENTS"),
    "-N123456789012345,-N000056,-A29.12.2025,-A,-N1,-N000000000000000,-N0",
  );
});

test("rejects changed navigation and a returned week that differs from the requested one", () => {
  const week = new Date("2026-09-07T00:00:00Z");
  assert.throws(() => scheduleWeekUrl('<a class="full-week" href="https://example.org/">Week</a>', base, week));
  assert.throws(() => scheduleWeekUrl("", scheduler("07.09.2026", "", ""), week));
  assert.doesNotThrow(() => assertScheduleWeek(weekHtml("2026-09-07"), base, week));
  assert.throws(() => assertScheduleWeek(weekHtml("2026-09-14"), base, week));
  assert.throws(() => assertScheduleWeek("<table></table>", base, week));
});

test("loads each requested personal historical week and retains midnight events", async () => {
  const originalFetch = globalThis.fetch;
  const requestedDates: string[] = [];
  const requestedMenus: string[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    const requested = url.searchParams.get("ARGUMENTS")?.split(",")[2]?.slice(2);
    const menu = url.searchParams.get("ARGUMENTS")?.split(",")[1]?.slice(2);
    if (requested) requestedDates.push(requested);
    if (menu) requestedMenus.push(menu);
    const html = !requested
      ? `<a href="${scheduler("14.09.2026")}">Course Schedule</a><a href="${scheduler("14.09.2026", "", "1", "000093")}">My Course Schedule</a>`
      : weekHtml(
          (
            { "14.09.2026": "2026-09-14", "07.09.2026": "2026-09-07", "31.08.2026": "2026-08-31" } as Record<
              string,
              string
            >
          )[requested]!,
          menu,
        );
    const response = new Response(html);
    Object.defineProperty(response, "url", { value: url.toString() });
    return response;
  };
  try {
    const client = await CampusNetClient.resume({
      cookieJar: new CookieJar().serializeSync()!,
      rootUrl: `${base}?APPNAME=CampusNet&PRGNAME=STARTPAGE_DISPATCH&ARGUMENTS=-N123456789012345`,
      issuedAt: Date.now(),
    });
    const events = await client.schedule("2026-08-30T22:00:00Z", "2026-09-13T21:59:59Z");
    assert.deepEqual(
      events.map((event) => event.startsAt),
      ["2026-08-30T22:00:00.000Z", "2026-09-06T22:00:00.000Z"],
    );
    assert.deepEqual(requestedDates, ["14.09.2026", "31.08.2026", "07.09.2026"]);
    assert.ok(requestedMenus.every((menu) => menu === "000093"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
