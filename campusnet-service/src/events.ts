import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { auditedFetch } from "./audit.js";

export type CampusEvent = {
  id: string;
  title: string;
  category?: string;
  startsAt: string;
  location?: string;
  url: string;
  isFree?: boolean;
};

const EVENTS_URL = "https://constructor.university/events";
let cache: { expiresAt: number; events: CampusEvent[] } | null = null;

export function parseEventsHtml(html: string): CampusEvent[] {
  const $ = cheerio.load(html);
  const events: CampusEvent[] = [];
  $(".view-content .col-lg-4.col-xl-4").each((_, node) => {
    const card = $(node);
    const anchor = card.find(".views-field-title a").first();
    const title = anchor.text().replace(/\s+/gu, " ").trim();
    const href = anchor.attr("href");
    const startsAt = card.find(".views-field-field-event-detail-date time").first().attr("datetime");
    if (!title || !href || !startsAt || Number.isNaN(Date.parse(startsAt))) return;
    const category = card.find(".views-field-event-category").text().replace(/\s+/gu, " ").trim() || undefined;
    const location =
      card.find(".views-field-field-event-detail-location").text().replace(/\s+/gu, " ").trim() || undefined;
    const url = new URL(href, EVENTS_URL).toString();
    events.push({
      id: createHash("sha256").update(url).digest("hex").slice(0, 20),
      title,
      category,
      startsAt: new Date(startsAt).toISOString(),
      location,
      url,
      isFree: /\bfree\b/iu.test(`${title} ${category ?? ""}`),
    });
  });
  return events.sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
}

export async function campusEvents(): Promise<CampusEvent[]> {
  if (cache && cache.expiresAt > Date.now()) return upcomingEvents(cache.events);
  const response = await auditedFetch(globalThis.fetch, "campusnet", "GET constructor.university/events", EVENTS_URL, {
    headers: { accept: "text/html", "accept-language": "en-US,en;q=0.9", "user-agent": "CampusPlus/1.0 events client" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Official events page returned HTTP ${response.status}.`);
  const events = parseEventsHtml(await response.text());
  cache = { expiresAt: Date.now() + 10 * 60_000, events };
  return upcomingEvents(events);
}

export function upcomingEvents(events: CampusEvent[], now = Date.now()): CampusEvent[] {
  return events.filter((event) => Date.parse(event.startsAt) >= now);
}
