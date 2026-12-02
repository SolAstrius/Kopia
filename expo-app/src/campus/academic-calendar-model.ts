import type { AcademicCalendarSection } from "@/api/types";

const months: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};
export function academicDateEnd(value: string): Date | null {
  const match = value.match(/(?:\d{1,2}\s*[-–]\s*)?(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/u);
  if (!match) return null;
  const month = months[match[2]!.toLowerCase()];
  if (month === undefined) return null;
  return new Date(Number(match[3]), month, Number(match[1]), 23, 59, 59, 999);
}
export function visibleAcademicSections(
  sections: AcademicCalendarSection[],
  showPast: boolean,
  now = new Date(),
): AcademicCalendarSection[] {
  if (showPast) return sections;
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        const end = academicDateEnd(item.date);
        return !end || end >= now;
      }),
    }))
    .filter((section) => section.items.length > 0);
}
