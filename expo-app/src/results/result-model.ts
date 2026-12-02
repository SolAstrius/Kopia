import type { CourseResult, ExamResult } from "../api/types";

function semesterRank(label?: string): number | undefined {
  if (!label) return undefined;
  const years = [...label.matchAll(/\b(?:19|20)\d{2}\b/gu)].map((match) => Number(match[0]));
  if (!years.length) return undefined;
  const season = /spring|frühjahr|summer/iu.test(label)
    ? 1
    : /fall|autumn|herbst/iu.test(label)
      ? 2
      : /winter/iu.test(label)
        ? 3
        : 0;
  return Math.max(...years) * 10 + season;
}

export function latestSemesterId(
  rows: Array<CourseResult | ExamResult>,
  semesters?: Array<{ id: string; label?: string }>,
): string {
  const populated = (semesters ?? []).filter((semester) => rows.some((row) => row.semesterId === semester.id));
  const ranked = populated
    .map((semester, index) => ({ semester, index, rank: semesterRank(semester.label) }))
    .filter((item) => item.rank !== undefined);
  if (ranked.length)
    return ranked.sort((left, right) => right.rank! - left.rank! || left.index - right.index)[0]!.semester.id;
  return populated[0]?.id ?? semesters?.[0]?.id ?? "all";
}

export function resultGroups<T extends CourseResult | ExamResult>(rows: T[], semesterId: string) {
  const groups = new Map<string, { id: string; title: string; rows: T[] }>();
  for (const row of rows) {
    if (semesterId !== "all" && row.semesterId !== semesterId) continue;
    const id = row.semesterId ?? "unspecified";
    if (!groups.has(id)) groups.set(id, { id, title: row.semester ?? "Semester not listed", rows: [] });
    groups.get(id)!.rows.push(row);
  }
  return [...groups.values()];
}

export function outcomeTone(value?: string): "positive" | "negative" | "neutral" {
  if (/^(?:fail(?:ed)?|not passed)$/iu.test(value ?? "")) return "negative";
  if (/^pass(?:ed)?$/iu.test(value ?? "")) return "positive";
  return "neutral";
}

export function resultDate(value?: string): string | undefined {
  if (!value) return undefined;
  const european = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/u);
  const date = european ? new Date(Number(european[3]), Number(european[2]) - 1, Number(european[1])) : new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export type StudySection = { id: string; title: string; rows: import("../api/types").StudyResult[] };
/** Follow the upstream group/subtotal boundaries without displaying every nested heading. */
export function studySections(rows: import("../api/types").StudyResult[]): StudySection[] {
  const headings: { id: string; title: string }[] = [];
  const sections = new Map<string, StudySection>();
  for (const row of rows) {
    if (row.kind === "group") {
      headings.push({ id: row.id, title: row.title });
      continue;
    }
    if (row.kind === "summary") {
      const title = row.title
        .replace(/^Sum\s+/iu, "")
        .trim()
        .toLowerCase();
      const index = headings.map((h) => h.title.toLowerCase()).lastIndexOf(title);
      if (index >= 0) headings.splice(index);
      continue;
    }
    const heading = headings[1] ?? headings[0] ?? { id: "requirements", title: "Requirements" };
    if (!sections.has(heading.id)) sections.set(heading.id, { ...heading, rows: [] });
    sections.get(heading.id)!.rows.push(row);
  }
  return [...sections.values()];
}
