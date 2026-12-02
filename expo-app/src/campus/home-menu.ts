import type { DiningMenu, DiningVenue } from "../api/types";

function campusClock(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (name: string) => parts.find((item) => item.type === name)!.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const minute = Number(part("hour")) * 60 + Number(part("minute"));
  return { today, minute };
}

/** Explicit browsing wins; otherwise use the campus date, not the UTC date. */
export function selectedDiningDay(venue: DiningVenue | undefined, selectedDate?: string, now = new Date()) {
  const days = [...(venue?.days ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  return days.find((day) => day.date === selectedDate) ?? days.find((day) => day.date >= campusClock(now).today);
}

type MealService = "Breakfast" | "Brunch" | "Lunch" | "Green Hub" | "Dinner" | "Other";
const services: MealService[] = ["Breakfast", "Brunch", "Lunch", "Green Hub", "Dinner", "Other"];
const serviceLabels: Record<MealService, RegExp> = {
  Breakfast: /breakfast/iu,
  Brunch: /brunch/iu,
  Lunch: /lunch|soup/iu,
  "Green Hub": /green\s*hub/iu,
  Dinner: /dinner|food court/iu,
  Other: /^other$/iu,
};

export function diningSections(venue: DiningVenue, day: DiningVenue["days"][number]) {
  const weekend = /Saturday|Sunday/iu.test(day.label);
  return services.flatMap((service) => {
    const meals = day.meals.filter(
      (meal) => (services.find((name) => serviceLabels[name].test(meal.category)) ?? "Other") === service,
    );
    if (!meals.length) return [];
    const opening = venue.openingHours.find((line) => serviceLabels[service].test(line));
    const closed = opening && (weekend ? /Mon[–-]Fri/iu.test(opening) : /Sat[–-]Sun/iu.test(opening));
    const times = closed ? undefined : opening?.match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/u);
    return [
      {
        label: service,
        meals,
        hours: times?.[0],
        end: times ? Number(times[3]) * 60 + Number(times[4]) : undefined,
        closed,
      },
    ];
  });
}

/** A compact preview of the next published service, never prototype menu data. */
export function nextDiningPreview(menu: DiningMenu | undefined, venueName: string, now = new Date()) {
  const { today, minute } = campusClock(now);
  const venue = menu?.venues.find((item) => item.name.toLowerCase().includes(venueName.toLowerCase()));
  if (!venue) return null;
  for (const day of [...venue.days].sort((a, b) => a.date.localeCompare(b.date))) {
    if (day.date < today) continue;
    for (const service of diningSections(venue, day)) {
      if (service.closed || (day.date === today && service.end !== undefined && minute >= service.end)) continue;
      const daysAway = Math.round(
        (Date.parse(`${day.date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000,
      );
      const dateLabel = daysAway === 0 ? "today" : daysAway === 1 ? "tomorrow" : day.label.toLowerCase();
      const serviceLabel = service.label === "Green Hub" ? service.label : service.label.toLowerCase();
      return {
        label: service.label === "Other" ? "Next meal" : `Next meal · ${serviceLabel}`,
        hours: [dateLabel, service.hours].filter(Boolean).join(" "),
        rows: service.meals.slice(0, 3).map((meal) => ({ title: meal.name, price: meal.price ?? "—" })),
      };
    }
  }
  return null;
}
