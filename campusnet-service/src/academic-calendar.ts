import { load } from "cheerio";

export type AcademicCalendarProgram = "degree" | "pre-degree";
export type AcademicCalendarSection = { title: string; items: Array<{ date: string; title: string }> };
export type AcademicCalendar = {
  academicYear: string;
  source: string;
  programs: Record<AcademicCalendarProgram, AcademicCalendarSection[]>;
};

const source = "https://constructor.university/student-life/academic-calendars/2026-2027";
let cached: { expires: number; value: AcademicCalendar } | null = null;

export function parseAcademicCalendarHtml(html: string): AcademicCalendar {
  const $ = load(html),
    programs: AcademicCalendar["programs"] = { degree: [], "pre-degree": [] };
  $(".paragraph--type--heading").each((_index, heading) => {
    const label = $(heading).text().replace(/\s+/gu, " ").trim();
    const program: AcademicCalendarProgram | undefined = /Pre-Degree/iu.test(label)
      ? "pre-degree"
      : /Degree Programs/iu.test(label)
        ? "degree"
        : undefined;
    if (!program) return;
    let node = $(heading).next();
    while (node.length && !node.hasClass("paragraph--type--heading")) {
      node.find("table").each((_tableIndex, table) => {
        const title = $(table).find("thead").text().replace(/\s+/gu, " ").trim() || "Academic dates";
        const items = $(table)
          .find("tbody tr")
          .toArray()
          .flatMap((row) => {
            const cells = $(row).find("td");
            const date = $(cells[0]).text().replace(/\s+/gu, " ").trim();
            const item = $(cells[1]).text().replace(/\s+/gu, " ").trim();
            return date && item ? [{ date, title: item }] : [];
          });
        if (items.length) programs[program].push({ title, items });
      });
      node = node.next();
    }
  });
  if (!programs.degree.length || !programs["pre-degree"].length)
    throw new Error("Official academic calendar format changed.");
  return { academicYear: "2026/2027", source, programs };
}

export async function academicCalendar(): Promise<AcademicCalendar> {
  if (cached && cached.expires > Date.now()) return cached.value;
  const response = await fetch(source, {
    headers: { accept: "text/html", "user-agent": "KOPIA Campus/1.0" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Academic calendar returned ${response.status}.`);
  const value = parseAcademicCalendarHtml(await response.text());
  cached = { expires: Date.now() + 6 * 60 * 60_000, value };
  return value;
}
