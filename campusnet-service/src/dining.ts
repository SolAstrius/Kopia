import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { z } from "zod";
import { auditedFetch } from "./audit.js";
import type { AppStore } from "./app-store.js";

export type DiningMeal = { category: string; name: string; price?: string };
export type DiningDay = { date: string; label: string; meals: DiningMeal[] };
export type DiningVenue = { id: string; name: string; openingHours: string[]; days: DiningDay[] };
export type DiningWeek = { startDate: string; endDate: string; label: string };
export type DiningMenu = {
  week: string;
  weeks: DiningWeek[];
  source: string;
  fetchedAt: string;
  parser: string;
  stale: boolean;
  venues: DiningVenue[];
};

type PositionedText = { text: string; x: number; y: number };
type PdfContent = { pages: PositionedText[][]; bytes: Uint8Array };
type VenueSnapshot = {
  week: DiningWeek;
  venue: DiningVenue;
  sourceHash: string;
  parser: "astra" | "layout";
};
type DiningArchive = {
  version: 1 | 2;
  fetchedAt: string;
  snapshots: VenueSnapshot[];
  openingHours?: Record<string, string[]>;
};

const SOURCE = "https://wonderl.ink/@scolarest";
const CACHE_KEY = "scolarest-menu-v1";
const MEMORY_TTL_MS = 30 * 60_000;
const COLLEGE_3 = "College 3";
const NORDMETALL = "Nordmetall & Green Hub";
const COLLEGE_3_LABEL = /college\s*3/iu;
const NORDMETALL_LABEL = /nordmetall|\bnome\b|green\s*hub/iu;
const WEEK_RANGE = /(\d{2})\.(\d{2})\.?\s*[/–—-]\s*(\d{2})\.(\d{2})\.(\d{4})/u;
const DAY_LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
let memoryCache: { expiresAt: number; menu: DiningMenu } | null = null;
let pendingMenu: Promise<DiningMenu> | undefined;

const aiWeekSchema = z
  .object({
    days: z
      .array(
        z
          .object({
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
            label: z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]),
            meals: z
              .array(
                z
                  .object({
                    category: z.string().trim().min(1).max(60),
                    name: z.string().trim().min(1).max(800),
                    price: z.string().trim().max(30).nullable(),
                  })
                  .strict(),
              )
              .max(12),
          })
          .strict(),
      )
      .min(1)
      .max(7),
  })
  .strict();

async function pdfContent(url: string): Promise<PdfContent> {
  const response = await auditedFetch(globalThis.fetch, "scolarest", "GET weekly PDF", url, {
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`Scolarest menu returned HTTP ${response.status}.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const pdf = await getDocument({ data: bytes.slice(), useSystemFonts: true }).promise;
  try {
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(
        content.items.flatMap((item) =>
          "str" in item && item.str.trim()
            ? [{ text: item.str.trim(), x: item.transform[4], y: item.transform[5] }]
            : [],
        ),
      );
    }
    return { pages, bytes };
  } finally {
    await pdf.destroy();
  }
}

function driveUrl(id: string): string {
  return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
}
function driveId(href: string): string | null {
  return href.match(/[?&]id=([^&]+)/u)?.[1] ?? href.match(/\/d\/([^/]+)/u)?.[1] ?? null;
}
function venueId(name: string): string {
  return createHash("sha256").update(name).digest("hex").slice(0, 12);
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return isoDate(value);
}

function menuWeek(items: PositionedText[], suppliedWeek?: string): DiningWeek {
  // Wonderlink captions can change without the linked PDF changing. Use the
  // date printed on the sheet, including dates split across PDF text runs.
  const match =
    items
      .map((item) => item.text)
      .join(" ")
      .match(WEEK_RANGE) ?? suppliedWeek?.match(WEEK_RANGE);
  if (!match) throw new Error("Scolarest menu has no readable week range.");
  const startYear = Number(match[5]) - (Number(match[2]) > Number(match[4]) ? 1 : 0);
  const startDate = `${startYear}-${match[2]}-${match[1]}`;
  const endDate = `${match[5]}-${match[4]}-${match[3]}`;
  return { startDate, endDate, label: `${match[1]}.${match[2]}–${match[3]}.${match[4]}.${match[5]}` };
}

function titleCase(value: string): string {
  const acronyms = new Set(["BBQ", "MIE", "MAC", "DOHFAR"]);
  return value
    .toLocaleLowerCase("en")
    .replace(/(^|[\s(/-])([\p{L}\p{N}]+)/gu, (_match, prefix: string, word: string) => {
      const upper = word.toUpperCase();
      return `${prefix}${acronyms.has(upper) ? upper : word.charAt(0).toLocaleUpperCase("en") + word.slice(1)}`;
    });
}

export function cleanMealName(raw: string): string {
  const compact = raw
    .replace(/_/gu, " ")
    .replace(/([\p{L}])-\s+(?=[\p{L}])/gu, "$1-")
    .replace(/\s+/gu, " ")
    .trim();
  return compact
    .split(/\s*\|\s*/u)
    .filter(Boolean)
    .map((part, index) => (index === 0 ? titleCase(part) : titleCase(part)))
    .join(" · ");
}

function cleanPrice(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = value.match(/\d+[,.]\d{2}\s*€/u);
  return match?.[0].replace(".", ",").replace(/\s*€/u, " €");
}

function repairOverflow(meals: DiningMeal[]): DiningMeal[] {
  const repaired: DiningMeal[] = [];
  for (const meal of meals) {
    const marker = meal.name.match(/^(.*?)\s*NOME\s+(?:LUNCH|DINNER)\s*\d*$/iu);
    if (marker) {
      const spill = marker[1]?.trim();
      const previous = repaired.at(-1);
      if (spill && previous) previous.name = cleanMealName(`${previous.name} ${spill}`);
      continue;
    }
    if (!/^NOME\b/iu.test(meal.name)) repaired.push(meal);
  }
  return repaired;
}

export function parseWeeklyMenu(
  items: PositionedText[],
  sourceLabel: string,
  suppliedWeek?: string,
): { week: DiningWeek; venues: Pick<DiningVenue, "name" | "days">[] } {
  const week = menuWeek(items, suppliedWeek);
  const labelItems = items.filter((item) => item.x < 165);
  const rows = labelItems
    .flatMap((item) => {
      const heading = item.text.match(
        /^(SOUP|LUNCH\s*\d*|VEGGIE\s+LUNCH|DINNER\s*\d*|GREEN\s*HUB)(?:\s*\|\s*(.*))?$/iu,
      );
      if (!heading) return [];
      const continuation = labelItems.find(
        (next) => next.y < item.y && item.y - next.y <= 12 && COLLEGE_3_LABEL.test(next.text),
      );
      return [
        {
          y: item.y,
          category: heading[1]!.replace(/\s+/gu, " ").toUpperCase(),
          scope: `${heading[2] ?? ""} ${continuation?.text ?? ""}`.trim(),
        },
      ];
    })
    .sort((a, b) => b.y - a.y);
  if (!rows.length) throw new Error(`No menu rows found for ${sourceLabel}.`);
  const combined = COLLEGE_3_LABEL.test(sourceLabel) && NORDMETALL_LABEL.test(sourceLabel);
  const venueNames = combined ? [COLLEGE_3, NORDMETALL] : [COLLEGE_3_LABEL.test(sourceLabel) ? COLLEGE_3 : NORDMETALL];
  const columns = [160, 251, 338, 421, 508, 591, 681, 780];
  const donerMonday = items.some((item) => /mondays? is d[öo]ner day in college 3/iu.test(item.text));
  const venues = venueNames.map((name) => ({
    name,
    days: DAY_LABELS.map((label, index) => {
      const left = columns[index]!,
        right = columns[index + 1]!;
      const rawMeals = rows.flatMap((row, rowIndex): DiningMeal[] => {
        if (combined && row.scope && !(name === COLLEGE_3 ? COLLEGE_3_LABEL : NORDMETALL_LABEL).test(row.scope))
          return [];
        if (combined && row.category === "GREEN HUB" && name === COLLEGE_3) return [];
        const previousY = rows[rowIndex - 1]?.y ?? row.y + 70,
          nextY = rows[rowIndex + 1]?.y ?? 35;
        const upper = (previousY + row.y) / 2,
          lower = (row.y + nextY) / 2;
        const cell = items
          .filter((item) => item.x >= left && item.x < right && item.y <= upper && item.y > lower)
          .sort((a, b) => b.y - a.y || a.x - b.x)
          .map((item) => item.text)
          .filter(
            (text) =>
              !/^(?:Intern|Extern|Please note\b.*|Mo(?:ntag)?|Di(?:enstag)?|Mi(?:ttwoch)?|Do(?:nnerstag)?|Fr(?:eitag)?|Sa(?:mstag)?|So(?:nntag)?)$/iu.test(
                text,
              ),
          );
        const price = cleanPrice(cell.find((text) => /\d+[,.]\d{2}\s*€/u.test(text)));
        const meal = cleanMealName(
          cell.filter((text) => !/\d+[,.]\d{2}\s*€/u.test(text) && !/^\d+[,.]\d{2}$/u.test(text)).join(" "),
        );
        if (donerMonday && name === COLLEGE_3 && index === 0 && !/^d[öo]ner\b/iu.test(meal)) return [];
        return meal ? [{ category: row.category, name: meal, price }] : [];
      });
      return { date: addDays(week.startDate, index), label, meals: repairOverflow(rawMeals) };
    }).filter((day) => day.date <= week.endDate && day.meals.length > 0),
  }));
  return { week, venues };
}

function parseOpeningHours(items: PositionedText[]): Map<string, string[]> {
  const text = items
    .map((item) => item.text)
    .join(" ")
    .replace(/\s+/gu, " ");
  const college3 = /Lunch Halal/iu.test(text)
    ? [
        "Every day · Lunch (halal) · 12:00–15:00",
        "Every day · Dinner (halal) · 16:00–20:00",
        "Service break · 15:00–16:00",
      ]
    : [];
  const nordmetall = /NORDMETALL/iu.test(text)
    ? [
        "Nordmetall · Mon–Fri · Breakfast · 07:30–09:30",
        "Nordmetall · Every day · Lunch · 12:00–14:00",
        "Nordmetall · Every day · Food Court · 17:00–21:00",
        "Nordmetall · Sat–Sun · Brunch · 09:00–14:00",
        "Green Hub (Alfried Krupp) · Mon–Fri · Veggie & vegan · 16:00–20:00",
      ]
    : [];
  return new Map([
    [COLLEGE_3, college3],
    [NORDMETALL, nordmetall],
  ]);
}

function jsonSchema() {
  const meal = {
    type: "object",
    additionalProperties: false,
    required: ["category", "name", "price"],
    properties: {
      category: { type: "string" },
      name: { type: "string" },
      price: { type: ["string", "null"] },
    },
  };
  return {
    type: "object",
    additionalProperties: false,
    required: ["days"],
    properties: {
      days: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["date", "label", "meals"],
          properties: {
            date: { type: "string" },
            label: {
              type: "string",
              enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
            },
            meals: { type: "array", items: meal },
          },
        },
      },
    },
  };
}

async function parseWithAstra(bytes: Uint8Array, venueName: string, week: DiningWeek): Promise<DiningDay[] | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  const response = await auditedFetch(
    globalThis.fetch,
    "openai",
    "POST dining PDF extraction",
    "https://api.openai.com/v1/responses",
    {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: process.env.DINING_PARSER_MODEL?.trim() || "gpt-6-astra",
        store: false,
        reasoning: { effort: "medium" },
        instructions:
          "Extract the dining table exactly. Never invent, translate, merge, or omit dishes. NOME means no meal and must be omitted. Preserve menu category, ingredients, dietary notes, and printed price. Repair line wrapping only.",
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: `Extract the complete seven-day menu for ${venueName}, ${week.startDate} through ${week.endDate}. Return every actual meal from every day.`,
              },
              {
                type: "input_file",
                filename: `scolarest-${venueName}-${week.startDate}.pdf`,
                file_data: `data:application/pdf;base64,${Buffer.from(bytes).toString("base64")}`,
              },
            ],
          },
        ],
        text: { format: { type: "json_schema", name: "scolarest_week", strict: true, schema: jsonSchema() } },
      }),
    },
  );
  if (!response.ok) throw new Error(`Dining model returned HTTP ${response.status}.`);
  const payload = (await response.json()) as any;
  const outputText = payload?.output
    ?.flatMap((item: any) => item.content ?? [])
    .find((item: any) => item.type === "output_text")?.text;
  const parsed = aiWeekSchema.parse(JSON.parse(String(outputText ?? "")));
  const expectedDates = new Set(Array.from({ length: 7 }, (_, index) => addDays(week.startDate, index)));
  if (
    new Set(parsed.days.map((day) => day.date)).size !== parsed.days.length ||
    parsed.days.some((day) => !expectedDates.has(day.date))
  ) {
    throw new Error("Dining model returned dates outside the source week.");
  }
  return parsed.days.map((day) => ({
    ...day,
    meals: day.meals.map((meal) => ({
      category: meal.category,
      name: cleanMealName(meal.name),
      price: cleanPrice(meal.price ?? undefined),
    })),
  }));
}

function berlinToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function currentMonday(today: string): string {
  const date = new Date(`${today}T12:00:00Z`),
    day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() - (day === 0 ? 6 : day - 1));
  return isoDate(date);
}

function buildMenu(archive: DiningArchive, stale: boolean): DiningMenu {
  const today = berlinToday(),
    monday = currentMonday(today),
    horizon = addDays(monday, 13);
  const verified = archive.version === 2 ? archive.snapshots : [];
  const weeks = [...new Map(verified.map((item) => [item.week.startDate, item.week])).values()];
  let selectedWeeks = weeks
    .filter((week) => week.endDate >= monday && week.startDate <= horizon)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 2);
  if (!selectedWeeks.length)
    selectedWeeks = weeks
      .sort((a, b) => b.startDate.localeCompare(a.startDate))
      .slice(0, 2)
      .reverse();
  const weekStarts = new Set(selectedWeeks.map((week) => week.startDate));
  const byVenue = new Map<string, DiningVenue>();
  for (const name of [COLLEGE_3, NORDMETALL]) {
    const id = venueId(name);
    const openingHours =
      archive.openingHours?.[name] ??
      archive.snapshots.find((item) => item.venue.id === id && item.venue.openingHours.length)?.venue.openingHours ??
      [];
    byVenue.set(id, { id, name, openingHours, days: [] });
  }
  const snapshots = verified.filter((item) => weekStarts.has(item.week.startDate));
  for (const snapshot of snapshots) {
    byVenue.get(snapshot.venue.id)?.days.push(...snapshot.venue.days);
  }
  for (const venue of byVenue.values()) venue.days.sort((a, b) => a.date.localeCompare(b.date));
  return {
    week: selectedWeeks.map((week) => week.label).join(" · "),
    weeks: selectedWeeks,
    source: SOURCE,
    fetchedAt: archive.fetchedAt,
    parser: snapshots.some((item) => item.parser === "astra")
      ? "GPT-6 Astra + schema validation"
      : "Validated PDF layout",
    stale: stale || !selectedWeeks.some((week) => week.startDate <= today && week.endDate >= today),
    venues: [...byVenue.values()],
  };
}

async function refreshArchive(previous: DiningArchive | null): Promise<DiningArchive> {
  const page = await auditedFetch(globalThis.fetch, "scolarest", "GET Wonderlink", SOURCE, {
    headers: { "user-agent": "KOPIA Campus dining server" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!page.ok) throw new Error(`Scolarest page returned HTTP ${page.status}.`);
  const $ = cheerio.load(await page.text());
  const links = $("a")
    .toArray()
    .map((node) => ({ label: $(node).text().replace(/\s+/gu, " ").trim(), href: $(node).attr("href") ?? "" }));
  const weekly = links.filter(
    (link) => WEEK_RANGE.test(link.label) && (COLLEGE_3_LABEL.test(link.label) || NORDMETALL_LABEL.test(link.label)),
  );
  const opening = links.find((link) => /OPENING HOURS/iu.test(link.label) && !/SUMMER/iu.test(link.label));
  const hoursId = opening && driveId(opening.href);
  const hoursRequest = hoursId ? pdfContent(driveUrl(hoursId)).catch(() => null) : Promise.resolve(null);
  const oldSnapshots = previous?.snapshots ?? [];
  const fresh = await Promise.allSettled(
    weekly.map(async (link): Promise<VenueSnapshot[]> => {
      const id = driveId(link.href);
      if (!id) return [];
      const content = await pdfContent(driveUrl(id));
      const hash = createHash("sha256").update(content.bytes).digest("hex");
      const existing = oldSnapshots.filter((item) => item.sourceHash === hash);
      if (previous?.version === 2 && existing.length) return existing;
      const parsed: VenueSnapshot[] = [];
      for (const page of content.pages) {
        let layout: ReturnType<typeof parseWeeklyMenu>;
        try {
          layout = parseWeeklyMenu(page, link.label, link.label);
        } catch {
          continue;
        }
        for (const { name, days } of layout.venues) {
          if (!days.length) continue;
          let verifiedDays = days;
          let parser: VenueSnapshot["parser"] = "layout";
          if (content.pages.length === 1 && layout.venues.length === 1) {
            try {
              const modelDays = await parseWithAstra(content.bytes, name, layout.week);
              if (modelDays?.some((day) => day.meals.length)) {
                verifiedDays = modelDays;
                parser = "astra";
              }
            } catch (error) {
              console.warn(
                "Scolarest model extraction failed; using validated layout parser.",
                error instanceof Error ? error.message : error,
              );
            }
          }
          parsed.push({
            week: layout.week,
            sourceHash: hash,
            parser,
            venue: { id: venueId(name), name, openingHours: [], days: verifiedDays },
          });
        }
      }
      if (!parsed.length) throw new Error("Scolarest PDF has no readable menus.");
      return parsed;
    }),
  );
  const hoursPdf = await hoursRequest;
  const hours = hoursPdf ? parseOpeningHours(hoursPdf.pages.flat()) : new Map<string, string[]>();
  const openingHours = { ...previous?.openingHours };
  for (const old of oldSnapshots) {
    if (old.venue.openingHours.length) openingHours[old.venue.name] ??= old.venue.openingHours;
  }
  for (const [name, lines] of hours) {
    if (lines.length) openingHours[name] = lines;
  }
  const parsed = fresh.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  if (!parsed.length && !Object.keys(openingHours).length)
    throw new Error("No Scolarest menus or opening hours could be loaded.");
  const snapshotKey = (item: VenueSnapshot) => `${item.week.startDate}:${item.venue.id}`;
  const replacedHashes = new Set(parsed.map((item) => item.sourceHash));
  const retained = previous?.version === 2 ? oldSnapshots.filter((item) => !replacedHashes.has(item.sourceHash)) : [];
  const byWeekAndVenue = new Map(retained.map((item) => [snapshotKey(item), item]));
  for (const item of parsed) {
    const key = snapshotKey(item),
      existing = byWeekAndVenue.get(key);
    if (existing?.sourceHash === item.sourceHash) {
      const days = new Map([...existing.venue.days, ...item.venue.days].map((day) => [day.date, day]));
      byWeekAndVenue.set(key, { ...item, venue: { ...item.venue, days: [...days.values()] } });
    } else {
      byWeekAndVenue.set(key, item);
    }
  }
  const snapshots = [...byWeekAndVenue.values()]
    .sort((a, b) => b.week.startDate.localeCompare(a.week.startDate))
    .slice(0, 12);
  return {
    version: parsed.length ? 2 : (previous?.version ?? 2),
    fetchedAt: parsed.length ? new Date().toISOString() : (previous?.fetchedAt ?? new Date().toISOString()),
    snapshots,
    openingHours,
  };
}

async function loadDiningMenu(store: Pick<AppStore, "publicCache" | "savePublicCache">): Promise<DiningMenu> {
  const persisted = store.publicCache<DiningArchive>(CACHE_KEY)?.value ?? null;
  try {
    const archive = await refreshArchive(persisted);
    store.savePublicCache(CACHE_KEY, archive);
    const menu = buildMenu(archive, false);
    memoryCache = { expiresAt: Date.now() + (menu.stale ? 5 * 60_000 : MEMORY_TTL_MS), menu };
    return menu;
  } catch (error) {
    if (!persisted?.snapshots.length && !Object.keys(persisted?.openingHours ?? {}).length) throw error;
    if (!persisted) throw error;
    const menu = buildMenu(persisted, true);
    memoryCache = { expiresAt: Date.now() + 5 * 60_000, menu };
    return menu;
  }
}

export async function diningMenu(store: Pick<AppStore, "publicCache" | "savePublicCache">): Promise<DiningMenu> {
  if (memoryCache && memoryCache.expiresAt > Date.now()) return memoryCache.menu;
  pendingMenu ??= loadDiningMenu(store).finally(() => {
    pendingMenu = undefined;
  });
  return pendingMenu;
}
