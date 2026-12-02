import { auditedFetch } from "./audit.js";

export type TransitDeparture = {
  id: string;
  line: "94" | "95" | "RS1";
  kind: "bus" | "train";
  stopName: string;
  destination: string;
  scheduledAt: string;
  realtimeAt?: string;
  delayMinutes: number;
  platform?: string;
  realtime: boolean;
  cancelled: boolean;
};

export type TransitBoard = { stopName: string; source: string; fetchedAt: string; departures: TransitDeparture[] };

const GATE = "https://fahrplaner.vbn.de/gate";
const boards = {
  buses: { extId: "9014229", stopName: "Taunusstraße", kind: "bus", lines: new Set(["94", "95"]) },
  rs1: { extId: "9014325", stopName: "Schönebeck", kind: "train", lines: new Set(["RS1"]) },
} as const;
let cache = new Map<string, { expiresAt: number; value: TransitBoard }>();

export function displayTransitDestination(line: TransitDeparture["line"], rawDestination: string): string {
  const destination = rawDestination.replace(/Verden\(Aller\)/u, "Verden (Aller)").trim();
  if (line === "94" || line === "95") {
    return destination;
  }
  if (/bremen[ -](?:hbf|hauptbahnhof)/iu.test(destination)) return "Bremen Hbf";
  if (/bremen[ -]farge|vegesack|blumenthal/iu.test(destination)) return destination;
  return `Bremen Hbf · ${destination}`;
}

function berlinParts(now = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { date: `${get("year")}${get("month")}${get("day")}`, time: `${get("hour")}${get("minute")}${get("second")}` };
}

function berlinIso(date: string, time: string): string {
  const y = Number(date.slice(0, 4)),
    m = Number(date.slice(4, 6)),
    d = Number(date.slice(6, 8));
  const offsetName =
    new Intl.DateTimeFormat("en", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset" })
      .formatToParts(new Date(Date.UTC(y, m - 1, d, 12)))
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT+1";
  const match = offsetName.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/u);
  const offset = match ? `${match[1]}${match[2]!.padStart(2, "0")}:${match[3] ?? "00"}` : "+01:00";
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6) || "00"}${offset}`;
}

export function hafasBerlinIso(date: string, rawTime: string): string {
  const value = rawTime.trim();
  const time = value.slice(-6).padStart(6, "0");
  const dayOffset = value.length > 6 ? Number(value.slice(0, -6)) : 0;
  const base = new Date(
    Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)) + dayOffset),
  );
  const departureDate = `${base.getUTCFullYear()}${String(base.getUTCMonth() + 1).padStart(2, "0")}${String(base.getUTCDate()).padStart(2, "0")}`;
  return berlinIso(departureDate, time);
}

async function singleTransitBoard(mode: "buses" | "rs1"): Promise<TransitBoard> {
  const saved = cache.get(mode);
  if (saved && saved.expiresAt > Date.now()) return saved.value;
  const target = boards[mode],
    now = berlinParts();
  const response = await auditedFetch(globalThis.fetch, "vbn", "POST StationBoard", GATE, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      ver: "1.66",
      lang: "deu",
      auth: { type: "AID", aid: "vbn89n98n908cv" },
      client: { id: "VBN", type: "WEB", name: "webapp", l: "vs_vbn" },
      svcReqL: [
        {
          meth: "StationBoard",
          req: {
            stbLoc: { type: "S", extId: target.extId },
            type: "DEP",
            date: now.date,
            time: now.time,
            maxJny: mode === "buses" ? 200 : 60,
          },
        },
      ],
    }),
  });
  if (!response.ok) throw new Error(`VBN live departures returned HTTP ${response.status}.`);
  const payload = (await response.json()) as any;
  const common = payload?.svcResL?.[0]?.res?.common;
  const journeys: any[] = payload?.svcResL?.[0]?.res?.jnyL ?? [];
  const departures = journeys.flatMap((journey): TransitDeparture[] => {
    const product = common?.prodL?.[journey.prodX] ?? {};
    const rawLine = String(product.nameS ?? product.prodCtx?.line ?? "")
      .replace(/\s+/gu, "")
      .toUpperCase();
    const line = rawLine === "RS1" ? "RS1" : rawLine === "94" ? "94" : rawLine === "95" ? "95" : null;
    if (!line || !target.lines.has(line as never)) return [];
    const stop = journey.stbStop ?? {},
      date = String(journey.date ?? now.date);
    const scheduled = String(stop.dTimeS ?? ""),
      realtime = stop.dTimeR ? String(stop.dTimeR) : undefined;
    if (scheduled.length < 4) return [];
    const scheduledAt = hafasBerlinIso(date, scheduled),
      realtimeAt = realtime ? hafasBerlinIso(date, realtime) : undefined;
    const rawPlatform = stop.dPltfR ?? stop.dPltfS;
    const platform =
      typeof rawPlatform === "string" ? rawPlatform : (rawPlatform?.txt ?? rawPlatform?.name ?? rawPlatform?.value);
    return [
      {
        id: `${mode}:${String(journey.jid ?? `${line}-${date}-${scheduled}-${journey.dirTxt}`)}`,
        line,
        kind: target.kind,
        stopName: target.stopName,
        destination: displayTransitDestination(line, String(journey.dirTxt ?? "Destination unavailable")),
        scheduledAt,
        realtimeAt,
        delayMinutes: realtimeAt ? Math.round((Date.parse(realtimeAt) - Date.parse(scheduledAt)) / 60_000) : 0,
        platform: platform === undefined ? undefined : String(platform).trim() || undefined,
        realtime: Boolean(realtimeAt || stop.dProgType),
        cancelled: Boolean(stop.dCncl || journey.isCncl),
      },
    ];
  });
  const value = {
    stopName: target.stopName,
    source: "VBN FahrPlaner live data",
    fetchedAt: new Date().toISOString(),
    departures,
  };
  cache.set(mode, { expiresAt: Date.now() + 20_000, value });
  return value;
}

export async function transitBoard(mode: "all" | "buses" | "rs1" = "all"): Promise<TransitBoard> {
  if (mode !== "all") return singleTransitBoard(mode);
  const saved = cache.get(mode);
  if (saved && saved.expiresAt > Date.now()) return saved.value;
  const [buses, trains] = await Promise.all([singleTransitBoard("buses"), singleTransitBoard("rs1")]);
  const departures = [...buses.departures, ...trains.departures].sort(
    (a, b) => Date.parse(a.realtimeAt ?? a.scheduledAt) - Date.parse(b.realtimeAt ?? b.scheduledAt),
  );
  const value = {
    stopName: "Taunusstraße + Schönebeck",
    source: "VBN FahrPlaner live data",
    fetchedAt: new Date().toISOString(),
    departures,
  };
  cache.set(mode, { expiresAt: Date.now() + 20_000, value });
  return value;
}
