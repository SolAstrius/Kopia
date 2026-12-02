export function startOfDay(value: Date): Date {
  const result = new Date(value);
  result.setHours(0, 0, 0, 0);
  return result;
}

export function startOfWeek(value: Date): Date {
  const result = startOfDay(value);
  const day = result.getDay() || 7;
  result.setDate(result.getDate() - day + 1);
  return result;
}

export function addDays(value: Date, days: number): Date {
  const result = new Date(value);
  result.setDate(result.getDate() + days);
  return result;
}

/** Current week first, then nearby weeks in priority order, covering ±14 days. */
export function scheduleWeekWindow(value: Date): Date[] {
  const monday = startOfWeek(value);
  return [0, 1, -1, 2, -2].map((offset) => addDays(monday, offset * 7));
}

export function endOfWeek(value: Date): Date {
  return new Date(addDays(startOfWeek(value), 7).getTime() - 1);
}

export function sameDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

export function formatDayTitle(value: Date): string {
  return new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short" }).format(value);
}

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}
