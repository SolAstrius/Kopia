import { loadHtml, normalizeText } from "./html.js";
import { CampusNetPageChangedError } from "./errors.js";

const DAY_MS = 86_400_000;

// UTC here represents a calendar date, not an event's instant. This keeps week
// arithmetic stable across the campus's spring/autumn daylight-saving changes.
function campusDate(value: string): Date {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
}

export function scheduleWeekStarts(from?: string, to?: string): Date[] {
  const start = campusDate(from ?? to ?? new Date().toISOString());
  const end = campusDate(to ?? from ?? new Date().toISOString());
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  end.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7));
  const count = Math.floor((end.getTime() - start.getTime()) / (7 * DAY_MS)) + 1;
  if (count < 1 || count > 6) throw new CampusNetPageChangedError("schedule", "Request at most 31 days at a time.");
  return Array.from({ length: count }, (_, index) => new Date(start.getTime() + index * 7 * DAY_MS));
}

function dateArgument(date: Date): string {
  return `-A${String(date.getUTCDate()).padStart(2, "0")}.${String(date.getUTCMonth() + 1).padStart(2, "0")}.${date.getUTCFullYear()}`;
}

export function scheduleWeekUrl(html: string, pageUrl: string, week: Date): string {
  const $ = loadHtml(html);
  const link =
    $("a.full-week").first().attr("href") ??
    $("a")
      .toArray()
      .find((node) => /^week$/iu.test(normalizeText($(node).text())));
  const href = typeof link === "string" ? link : link ? $(link).attr("href") : undefined;
  const url = new URL(href ?? pageUrl, pageUrl);
  const args = url.searchParams.get("ARGUMENTS")?.split(",");
  if (
    url.protocol !== "https:" ||
    url.hostname !== "campusnet.constructor.university" ||
    url.searchParams.get("PRGNAME") !== "SCHEDULER" ||
    !args ||
    !/^-A\d{2}[./]\d{2}[./]\d{4}$/u.test(args[2] ?? "") ||
    args[4] !== "-N1" ||
    !/^-A[PN]?$/u.test(args[3] ?? "")
  ) {
    throw new CampusNetPageChangedError("schedule navigation");
  }
  // Preserve the live session, menu and view arguments discovered from CampusNet.
  // Change only its date and clear previous/next navigation.
  args[2] = dateArgument(week);
  args[3] = "-A";
  url.searchParams.set("ARGUMENTS", args.join(","));
  return url.toString();
}

export function assertScheduleWeek(html: string, pageUrl: string, week: Date): void {
  const $ = loadHtml(html);
  const headers = $("th.weekday").toArray();
  if (headers.length !== 7) throw new CampusNetPageChangedError("schedule week", "The full week was not returned.");
  for (const [index, header] of headers.entries()) {
    const expected = new Date(week.getTime() + index * DAY_MS);
    const href = $(header).find("a[href]").attr("href");
    const actual = href ? new URL(href, pageUrl).searchParams.get("ARGUMENTS")?.split(",")[2] : undefined;
    if (actual !== dateArgument(expected)) {
      throw new CampusNetPageChangedError("schedule week", "CampusNet did not return the requested dates.");
    }
  }
}
