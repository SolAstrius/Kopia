import type { TransitDeparture } from "@/api/types";

export type TransitMode = "Bus" | "Train";
export type TransitDirection = "Kaufland" | "Knups" | "Bremen Hbf" | "Bremen-Farge";

export function actualTransitDate(item: TransitDeparture): Date {
  return new Date(item.realtimeAt ?? item.scheduledAt);
}

export function transitDisplayDestination(item: TransitDeparture): string {
  return item.kind === "bus" ? item.destination.replace(/\s*·\s*Kaufland\s*$/iu, "").trim() : item.destination;
}

export function transitDirectionFor(item: TransitDeparture): TransitDirection | null {
  if (item.kind === "train") {
    return /farge|vegesack|blumenthal/iu.test(item.destination) && !/hbf|hauptbahnhof/iu.test(item.destination)
      ? "Bremen-Farge"
      : "Bremen Hbf";
  }
  if (
    /kaufland|vegesack|schwanewede|bockhorn|blumenthal|l[uü]ssum|neuenkirchen|r[oö]nnebeck|farge/iu.test(
      item.destination,
    )
  )
    return "Kaufland";
  if (/knups|knoops|gr[öo]pelingen|marßel|burg/iu.test(item.destination)) return "Knups";
  return null;
}

export function transitDirections(mode: TransitMode, rows: TransitDeparture[]): TransitDirection[] {
  const available = new Set(rows.map(transitDirectionFor));
  const preferred: TransitDirection[] = mode === "Bus" ? ["Kaufland", "Knups"] : ["Bremen Hbf", "Bremen-Farge"];
  return preferred.filter((label) => available.has(label));
}

export function upcomingTransit(
  rows: TransitDeparture[],
  mode: TransitMode,
  direction?: TransitDirection,
): TransitDeparture[] {
  return rows
    .filter((item) => (mode === "Bus" ? item.kind === "bus" : item.kind === "train"))
    .filter((item) => !direction || transitDirectionFor(item) === direction)
    .filter((item) => actualTransitDate(item).getTime() >= Date.now() - 60_000)
    .sort((left, right) => actualTransitDate(left).getTime() - actualTransitDate(right).getTime());
}

export function nearestTransit(rows: TransitDeparture[], mode: TransitMode, limit: number): TransitDeparture[] {
  return upcomingTransit(rows, mode)
    .filter((item) => !item.cancelled)
    .slice(0, limit);
}

export function transitDue(item: TransitDeparture): string {
  const minutes = Math.max(0, Math.round((actualTransitDate(item).getTime() - Date.now()) / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
