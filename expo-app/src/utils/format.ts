import { startOfDay } from "@/utils/dates";

export function initials(name: string): string {
  return name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

/** "today", "tomorrow" or the lower-case weekday name. */
export function relativeDay(date: Date): string {
  const today = startOfDay(new Date()).getTime();
  const target = startOfDay(date).getTime();
  const distance = Math.round((target - today) / 86_400_000);
  if (distance === 0) return "today";
  if (distance === 1) return "tomorrow";
  return new Intl.DateTimeFormat("en", { weekday: "long" }).format(date).toLocaleLowerCase("en");
}

/** Due date as "today" (including overdue), "tomorrow" or "in N days". */
export function relativeDue(value: string): string {
  const days = Math.ceil((Date.parse(value) - Date.now()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}
