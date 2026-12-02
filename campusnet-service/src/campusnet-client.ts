import { createHash } from "node:crypto";
import type { AnyNode } from "domhandler";
import makeFetchCookie from "fetch-cookie";
import { CookieJar } from "tough-cookie";
import { auditedFetch } from "./audit.js";
import {
  CampusNetPageChangedError,
  CampusNetUnavailableError,
  InvalidCredentialsError,
  SessionExpiredError,
} from "./errors.js";
import {
  automaticRedirectUrl,
  directRows,
  findLink,
  htmlTables,
  loadHtml,
  normalizeText,
  requireLink,
  responseHtml,
  tableRows,
} from "./html.js";
import type { AcademicResults, Course, CourseResult, ExamResult, ScheduleEvent, StudyResult } from "./models.js";
import type { SessionPayload } from "./session-payload.js";
import { resultChoices, resultsSelectionRequest } from "./results-navigation.js";
import { assertScheduleWeek, scheduleWeekStarts, scheduleWeekUrl } from "./schedule-navigation.js";

const START_URL =
  "https://campusnet.constructor.university/scripts/mgrqispi.dll?APPNAME=CampusNet&PRGNAME=STARTPAGE_DISPATCH&ARGUMENTS=-N000000000000001";

const LINK_LABELS = {
  schedule: [
    "My Course Schedule",
    "My schedule",
    "This Week",
    "Course Schedule",
    "Schedule",
    "Timetable",
    "Today",
    "This Month",
  ],
  courses: ["My courses", "Courses", "Course overview", "Modules", "My modules"],
  studyResults: ["Study Results", "Study results"],
  courseResults: ["Course Results", "Course results"],
  examResults: ["Exam Results", "Examination results"],
} as const;

const LEAF_LINK_LABELS = {
  schedule: ["Week", "This Week", "Today"],
  courses: ["My Courses", "My courses"],
  studyResults: ["Study Results", "Study results"],
  courseResults: ["Course Results", "Course results"],
  examResults: ["Exam Results", "Examination results"],
} as const;

const HTML_HEADERS = {
  accept: "text/html,application/xhtml+xml",
  "accept-language": "en-US,en;q=0.9",
  "user-agent": "CampusPlus/1.0 CampusNet compatibility adapter",
} as const;
const CAMPUSNET_HOSTS = new Set(["campusnet.constructor.university", "campusnet-dsf.constructor.university"]);
const CAMPUSNET_REQUEST_TIMEOUT_MS = Math.min(
  Math.max(Number(process.env.CAMPUSNET_REQUEST_TIMEOUT_MS ?? "30000") || 30_000, 5_000),
  60_000,
);

type LoadedPage = { html: string; url: string };

function officialCampusUrl(value: string, base?: string, feature = "redirect"): string {
  const url = new URL(value, base);
  if (url.protocol !== "https:" || !CAMPUSNET_HOSTS.has(url.hostname)) {
    throw new CampusNetPageChangedError(feature, `Unexpected destination: ${url.hostname}`);
  }
  return url.toString();
}

export function authenticatedStartUrl(callback: string): string | null {
  const url = new URL(officialCampusUrl(callback, undefined, "OIDC callback"));
  if (url.hostname !== "campusnet.constructor.university") return null;
  const sessionArgument = url.searchParams.get("ARGUMENTS")?.match(/-N\d{15}/u)?.[0];
  if (!sessionArgument) return null;
  url.search = "";
  url.searchParams.set("APPNAME", "CampusNet");
  url.searchParams.set("PRGNAME", "STARTPAGE_DISPATCH");
  url.searchParams.set("ARGUMENTS", sessionArgument);
  return url.toString();
}

export function refreshRedirectUrl(value: string | null, base: string): string | null {
  const target = value?.match(/(?:^|;)\s*url\s*=\s*["']?([^"']+)/iu)?.[1]?.trim();
  return target ? officialCampusUrl(target, base, "refresh redirect") : null;
}

export function campusNetUserFromHtml(html: string, username?: string): { displayName: string; username?: string } {
  const $ = loadHtml(html);
  const direct = normalizeText($("#loginDataName, .loginDataName").first().text())
    .replace(/^name\s*:\s*/iu, "")
    .trim();
  const loginData = normalizeText($("#loginData").first().text());
  const embedded = loginData.match(/\bname\s*:\s*(.+?)(?=\s+on\s*:|$)/iu)?.[1]?.trim();
  const displayName = [direct, embedded].find(
    (value) => value && value.length <= 120 && !/campusnet|constructor university|log out|logout/iu.test(value),
  );
  return { displayName: displayName ?? username ?? "CampusNet user", username };
}

async function submitLoginForm(
  fetcher: typeof globalThis.fetch,
  action: string,
  referer: string,
  body: URLSearchParams,
): Promise<Response> {
  let url = officialCampusUrl(action, referer, "login");
  let method: "GET" | "POST" = "POST";
  for (let redirectCount = 0; redirectCount < 8; redirectCount += 1) {
    const response = await auditedFetch(fetcher, "campusnet", "identity login", url, {
      method,
      redirect: "manual",
      headers:
        method === "POST"
          ? {
              ...HTML_HEADERS,
              "content-type": "application/x-www-form-urlencoded",
              origin: "https://campusnet-dsf.constructor.university",
              referer,
            }
          : HTML_HEADERS,
      body: method === "POST" ? body : undefined,
      signal: AbortSignal.timeout(CAMPUSNET_REQUEST_TIMEOUT_MS),
    });
    if (response.status < 300 || response.status > 399) return response;
    const location = response.headers.get("location");
    if (!location) return response;
    url = officialCampusUrl(location, url, "login redirect");
    if (response.status !== 307 && response.status !== 308) method = "GET";
  }
  throw new CampusNetPageChangedError("login redirect", "Too many redirects.");
}

function stableId(parts: Array<string | undefined>): string {
  return createHash("sha256").update(parts.filter(Boolean).join("\u001f")).digest("hex").slice(0, 20);
}

function uniqueById<T extends { id: string }>(values: T[]): T[] {
  return [...new Map(values.map((value) => [value.id, value])).values()];
}

function parseNumber(value: string): number | undefined {
  const normalized = value.replace(",", ".").match(/-?\d+(?:\.\d+)?/u)?.[0];
  return normalized ? Number(normalized) : undefined;
}

function validLocalDate(year: number, month: number, day: number): Date | null {
  const value = new Date(year, month - 1, day);
  return value.getFullYear() === year && value.getMonth() === month - 1 && value.getDate() === day ? value : null;
}

function parseDateToken(value: string): Date | null {
  const iso = value.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/u);
  if (iso) return validLocalDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const european = value.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2}|20\d{2})\b/u);
  if (european) {
    const rawYear = Number(european[3]);
    return validLocalDate(rawYear < 100 ? 2000 + rawYear : rawYear, Number(european[2]), Number(european[1]));
  }
  const named = value.match(
    /\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(20\d{2})\b/iu,
  );
  if (named) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(
      named[2]!.slice(0, 3).toLowerCase(),
    );
    return validLocalDate(Number(named[3]), month + 1, Number(named[1]));
  }
  return null;
}

export function withTime(date: Date, time: string): string {
  const [hours = "0", minutes = "0"] = time.split(":");
  const wallClockUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), Number(hours), Number(minutes));
  const berlinOffset = (instant: number): number => {
    const zoneName = new Intl.DateTimeFormat("en", {
      timeZone: "Europe/Berlin",
      timeZoneName: "longOffset",
      hour: "2-digit",
    })
      .formatToParts(new Date(instant))
      .find((part) => part.type === "timeZoneName")?.value;
    const match = zoneName?.match(/GMT([+-])(\d{2}):(\d{2})/u);
    if (!match) return 0;
    const magnitude = Number(match[2]) * 60 + Number(match[3]);
    return match[1] === "-" ? -magnitude : magnitude;
  };
  const firstPass = wallClockUtc - berlinOffset(wallClockUtc) * 60_000;
  return new Date(wallClockUtc - berlinOffset(firstPass) * 60_000).toISOString();
}

export class CampusNetClient {
  private readonly fetch: typeof globalThis.fetch;
  private lastPage: LoadedPage | null = null;
  // POST results pages have a bare form-action URL. Preserve the last replayable
  // GET separately: requesting a form action without its body loses the session.
  private resumeUrl: string | null = null;

  private constructor(
    private readonly jar: CookieJar,
    private readonly username?: string,
  ) {
    this.fetch = makeFetchCookie(globalThis.fetch, jar);
  }

  static async login(username: string, password: string): Promise<CampusNetClient> {
    const client = new CampusNetClient(new CookieJar(), username);
    const start = await client.get(START_URL);
    const $start = loadHtml(start.html);
    const loginUrl = requireLink($start, start.url, ["Log in", "Login"], "login");
    const loginPage = await client.get(loginUrl);
    const $login = loadHtml(loginPage.html);
    const form = $login("form").first();
    if (form.length === 0) throw new CampusNetPageChangedError("login form");
    const action = form.attr("action") || loginPage.url;

    const body = new URLSearchParams();
    form.find("input[name]").each((_index, element) => {
      const input = $login(element);
      const name = input.attr("name");
      if (name) body.append(name, input.attr("value") ?? "");
    });
    body.set("Username", username);
    body.set("Password", password);
    body.set("RememberLogin", "false");
    body.set("button", "login");
    let response: Response;
    try {
      response = await submitLoginForm(client.fetch, action, loginPage.url, body);
    } catch {
      throw new CampusNetPageChangedError("login", "The official CampusNet identity service did not respond.");
    }
    if (!response.ok) {
      throw new CampusNetPageChangedError("login", `${response.status} ${response.statusText}`);
    }
    const headerRedirect = refreshRedirectUrl(response.headers.get("refresh"), response.url);
    const html = await responseHtml(response);
    const finalUrl = response.url;
    const $final = loadHtml(html);
    const stillHasPassword = $final('input[type="password"]').length > 0;
    const invalidMessage = normalizeText($final("body").text()).toLocaleLowerCase("en");
    if (
      stillHasPassword ||
      finalUrl.includes("/IdentityServer/Account/Login") ||
      invalidMessage.includes("invalid username") ||
      invalidMessage.includes("invalid credentials")
    ) {
      throw new InvalidCredentialsError();
    }
    const callbackUrl = new URL(officialCampusUrl(finalUrl, undefined, "OIDC callback"));
    if (callbackUrl.hostname !== "campusnet.constructor.university") {
      throw new CampusNetPageChangedError("OIDC callback", `Unexpected destination: ${callbackUrl.hostname}`);
    }
    client.lastPage = { html, url: finalUrl };
    const authenticatedRedirect = automaticRedirectUrl($final, finalUrl);
    const authenticatedStart = authenticatedStartUrl(finalUrl);
    if (headerRedirect) {
      await client.get(headerRedirect);
    } else if (authenticatedRedirect) {
      await client.get(authenticatedRedirect);
    } else if (authenticatedStart) {
      await client.get(authenticatedStart);
    }
    return client;
  }

  static async resume(payload: SessionPayload): Promise<CampusNetClient> {
    const root = new URL(officialCampusUrl(payload.rootUrl));
    if (root.pathname.endsWith("/mgrqispi.dll") && !root.searchParams.has("ARGUMENTS")) {
      // Recover records saved by the old POST implementation through the normal
      // single, server-side re-login path, keeping the app's opaque token stable.
      throw new SessionExpiredError("The saved CampusNet navigation context is incomplete.");
    }
    const jar = CookieJar.deserializeSync(payload.cookieJar);
    const client = new CampusNetClient(jar, payload.username);
    const page = await client.get(payload.rootUrl);
    if (client.isSignedOut(page)) throw new SessionExpiredError();
    return client;
  }

  sessionPayload(): SessionPayload {
    if (!this.lastPage || !this.resumeUrl) throw new SessionExpiredError();
    const cookieJar = this.jar.serializeSync();
    if (!cookieJar) throw new SessionExpiredError();
    return {
      cookieJar,
      rootUrl: this.resumeUrl,
      issuedAt: Date.now(),
      username: this.username,
    };
  }

  user(): { displayName: string; username?: string } {
    if (!this.lastPage) throw new SessionExpiredError();
    return campusNetUserFromHtml(this.lastPage.html, this.username);
  }

  async logout(): Promise<void> {
    const root = this.lastPage ?? (await this.get(START_URL));
    const logoutUrl = findLink(loadHtml(root.html), root.url, ["Log out", "Logout", "Sign out"]);
    if (logoutUrl) await this.get(logoutUrl);
    this.lastPage = null;
  }

  async schedule(from?: string, to?: string): Promise<ScheduleEvent[]> {
    let page = await this.followFeature("schedule");
    const events: ScheduleEvent[] = [];
    for (const week of scheduleWeekStarts(from, to)) {
      page = await this.get(scheduleWeekUrl(page.html, page.url, week));
      if (this.isSignedOut(page)) throw new SessionExpiredError();
      assertScheduleWeek(page.html, page.url, week);
      // Anchor the year to the fetched week, including Dec/Jan boundaries.
      const weekStart = withTime(new Date(week.getUTCFullYear(), week.getUTCMonth(), week.getUTCDate()), "00:00");
      events.push(...parseScheduleHtml(page.html, weekStart));
    }
    return uniqueById(events)
      .filter(
        (event) =>
          (!from || event.startsAt >= new Date(from).toISOString()) &&
          (!to || event.startsAt <= new Date(to).toISOString()),
      )
      .sort((left, right) => left.startsAt.localeCompare(right.startsAt));
  }

  async courses(): Promise<Course[]> {
    const page = await this.followFeature("courses");
    return parseCoursesHtml(page.html);
  }

  async results(studyId?: string): Promise<AcademicResults> {
    let studyPage = await this.followFeature("studyResults");
    const programs = resultChoices(studyPage.html, "study");
    const program = studyId
      ? programs.find((p) => p.id === studyId)
      : (programs.find((p) => p.selected && !/^guest$/iu.test(p.label)) ??
        programs.find((p) => !/^guest$/iu.test(p.label)) ??
        programs[0]);
    if (studyId && !program)
      throw new CampusNetPageChangedError("study programme", "This programme is no longer available.");
    if (program && !program.selected) studyPage = await this.selectResultPage(studyPage, "study", program.id);
    const study = parseAcademicResultsHtml(studyPage.html);
    const semesters = new Map<string, { id: string; label: string; gpa?: number }>();
    const courseResults: CourseResult[] = [];
    const examResults: ExamResult[] = [];
    for (const feature of ["courseResults", "examResults"] as const) {
      const first = await this.followFeature(feature);
      const choices = resultChoices(first.html, "semester").filter((p) => !/^<?all>?$/iu.test(p.label));
      for (const choice of choices.length ? choices : [undefined]) {
        const page = !choice || choice.selected ? first : await this.selectResultPage(first, "semester", choice.id);
        const term = choice ? { semesterId: choice.id, semester: choice.label } : {};
        if (choice && !semesters.has(choice.id)) semesters.set(choice.id, { id: choice.id, label: choice.label });
        if (feature === "courseResults") {
          courseResults.push(
            ...parseCourseResultsHtml(page.html).map((row) => ({
              ...row,
              ...term,
              id: stableId([row.id, choice?.id]),
            })),
          );
          if (choice) semesters.get(choice.id)!.gpa = parseCourseResultsSemesterGpaHtml(page.html);
        } else {
          examResults.push(
            ...parseExamResultsHtml(page.html).map((row) => ({ ...row, ...term, id: stableId([row.id, choice?.id]) })),
          );
        }
      }
    }
    return {
      ...study,
      courseResults,
      examResults,
      semesters: [...semesters.values()],
      studyPrograms: programs.map(({ id, label }) => ({ id, label })),
      studyProgram: program ? { id: program.id, label: program.label } : undefined,
    };
  }

  private async selectResultPage(page: LoadedPage, field: "study" | "semester", id: string): Promise<LoadedPage> {
    const request = resultsSelectionRequest(page, field, id);
    const selected = await this.get(request.url, request.init);
    if (this.isSignedOut(selected)) throw new SessionExpiredError();
    if (!resultChoices(selected.html, field).some((p) => p.id === id && p.selected)) {
      throw new CampusNetPageChangedError("results selection", "CampusNet returned a different selection.");
    }
    return selected;
  }

  private async followFeature(feature: keyof typeof LINK_LABELS): Promise<LoadedPage> {
    let root = this.lastPage ?? (await this.get(START_URL));
    let url: string | null = null;
    // CampusNet occasionally returns its authenticated page before the full
    // navigation is present. Re-fetch the same authenticated page once rather
    // than surfacing a permanent "page changed" error for that transient state.
    for (let attempt = 0; attempt < 2 && !url; attempt += 1) {
      const $ = loadHtml(root.html);
      url = findLink($, root.url, LINK_LABELS[feature]);
      if (!url) {
        const homeLink = findLink($, root.url, ["Start page", "Home", "My CampusNet"]);
        if (homeLink) {
          root = await this.get(homeLink);
          if (this.isSignedOut(root)) throw new SessionExpiredError();
          url = findLink(loadHtml(root.html), root.url, LINK_LABELS[feature]);
        }
      }
      if (!url && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        root = await this.get(root.url);
        if (this.isSignedOut(root)) throw new SessionExpiredError();
      }
    }
    if (!url) throw new CampusNetPageChangedError(feature);
    let page = await this.get(url);
    if (this.isSignedOut(page)) throw new SessionExpiredError();
    const leaf = findLink(loadHtml(page.html), page.url, LEAF_LINK_LABELS[feature]);
    if (leaf && leaf !== page.url) {
      page = await this.get(leaf);
      if (this.isSignedOut(page)) throw new SessionExpiredError();
    }
    return page;
  }

  private isSignedOut(page: LoadedPage): boolean {
    const $ = loadHtml(page.html);
    return (
      page.url.includes("/IdentityServer/Account/Login") ||
      $("a")
        .toArray()
        .some((element) => /^(log in|login)$/i.test(normalizeText($(element).text())))
    );
  }

  private async get(url: string, init: RequestInit = {}): Promise<LoadedPage> {
    let currentUrl = officialCampusUrl(url);
    for (let redirects = 0; redirects < 8; redirects += 1) {
      let response: Response;
      try {
        const target = new URL(currentUrl);
        response = await auditedFetch(
          this.fetch,
          "campusnet",
          `${redirects === 0 ? (init.method ?? "GET") : "GET"} ${target.hostname}${target.pathname}`,
          currentUrl,
          {
            ...(redirects === 0 ? init : {}),
            redirect: "manual",
            headers: { ...HTML_HEADERS, ...(redirects === 0 ? init.headers : {}) },
            signal: AbortSignal.timeout(CAMPUSNET_REQUEST_TIMEOUT_MS),
          },
        );
      } catch {
        throw new CampusNetUnavailableError();
      }
      if (response.status >= 300 && response.status <= 399) {
        const location = response.headers.get("location");
        if (!location) {
          throw new CampusNetPageChangedError("redirect", `${response.status} without Location.`);
        }
        currentUrl = officialCampusUrl(location, currentUrl);
        continue;
      }
      if (response.status >= 500 || response.status === 429) throw new CampusNetUnavailableError();
      if (!response.ok) {
        throw new CampusNetPageChangedError("page", `${response.status} ${response.statusText}`);
      }
      officialCampusUrl(response.url);
      const page = { html: await responseHtml(response), url: response.url };
      const automatic = automaticRedirectUrl(loadHtml(page.html), page.url);
      if (!automatic) {
        this.lastPage = page;
        const pageUrl = new URL(page.url);
        const replayable = !pageUrl.pathname.endsWith("/mgrqispi.dll") || pageUrl.searchParams.has("ARGUMENTS");
        if ((redirects > 0 || !init.method || init.method.toUpperCase() === "GET") && replayable) {
          this.resumeUrl = page.url;
        }
        return page;
      }
      currentUrl = officialCampusUrl(automatic);
    }
    throw new CampusNetPageChangedError("redirect", "Too many HTML redirects.");
  }
}

function tableRecords(html: string): Array<{ cells: string[]; headers: string[] }> {
  const $ = loadHtml(html);
  const structured = htmlTables($).flatMap((table) => table.rows.map((cells) => ({ cells, headers: table.headers })));
  return structured.length > 0 ? structured : tableRows($).map((cells) => ({ cells, headers: [] }));
}

export function parseScheduleHtml(html: string, from?: string, to?: string): ScheduleEvent[] {
  const $ = loadHtml(html);
  const campusGrid = $("table")
    .toArray()
    .find((table) => $(table).find("th.weekday").length > 0 && $(table).find(".time").length > 0);
  if (campusGrid) return parseCampusScheduleGrid($, campusGrid, from, to);

  const events: ScheduleEvent[] = [];
  let activeDate: Date | null = null;

  for (const { cells, headers } of tableRecords(html)) {
    const rowText = cells.join(" · ");
    const column = (pattern: RegExp): string | undefined => {
      const index = headers.findIndex((header) => pattern.test(header));
      return index >= 0 ? cells[index] : undefined;
    };
    activeDate = parseDateToken(column(/date|day/i) ?? "") ?? parseDateToken(rowText) ?? activeDate;
    const times = rowText.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/gu) ?? [];
    if (!activeDate || times.length === 0) continue;

    const semantic = cells.filter(
      (cell) =>
        !parseDateToken(cell) && !/^([01]?\d|2[0-3]):[0-5]\d(?:\s*[-–]\s*([01]?\d|2[0-3]):[0-5]\d)?$/u.test(cell),
    );
    const kind =
      column(/type|kind/i) ??
      semantic.find((cell) => /^(?:lecture|seminar|tutorial|lab|exercise|exam|meeting|appointment)$/iu.test(cell));
    const title =
      column(/^(?:(?:course|module|event|appointment)(?:\s+(?:title|name))?|title|name)$/i) ??
      semantic.find((cell) => cell !== kind && cell.length > 2) ??
      "Campus event";
    const details = semantic.filter((cell) => cell !== title && cell !== kind);
    const startsAt = withTime(activeDate, times[0]!);
    const endsAt = times[1] ? withTime(activeDate, times[1]) : undefined;
    if (from && startsAt < new Date(from).toISOString()) continue;
    if (to && startsAt > new Date(to).toISOString()) continue;
    events.push({
      id: stableId([startsAt, endsAt, title, rowText]),
      title,
      startsAt,
      endsAt,
      location: column(/room|location|place/i) ?? details[0],
      lecturer: column(/instructor|lecturer|professor|teacher/i) ?? details[1],
      kind,
    });
  }

  return uniqueById(events).sort((left, right) => left.startsAt.localeCompare(right.startsAt));
}

function parseCampusScheduleGrid(
  $: ReturnType<typeof loadHtml>,
  table: AnyNode,
  from?: string,
  to?: string,
): ScheduleEvent[] {
  const anchor = from && !Number.isNaN(Date.parse(from)) ? new Date(from) : new Date();
  const dayDates = $(table)
    .find("th.weekday")
    .toArray()
    .flatMap((header) =>
      Array.from({ length: Math.max(1, Number.parseInt($(header).attr("colspan") ?? "1", 10) || 1) }, () =>
        scheduleHeaderDate(normalizeText($(header).text()), anchor),
      ),
    );
  if (dayDates.length === 0 || dayDates.every((date) => date === null)) return [];

  const rows = [
    ...$(table).children("tr").toArray(),
    ...$(table).children("thead, tbody, tfoot").children("tr").toArray(),
  ];
  const occupied = Array.from({ length: dayDates.length }, () => 0);
  const events: ScheduleEvent[] = [];

  for (const row of rows) {
    const cells = $(row).children("th, td").toArray();
    const timeCell = cells.find((cell) => $(cell).hasClass("time"));
    if (!timeCell) continue;
    const rowTime = normalizeText($(timeCell).text());
    let dayIndex = 0;

    for (const cell of cells) {
      if (cell === timeCell) continue;
      while (dayIndex < occupied.length && occupied[dayIndex]! > 0) dayIndex += 1;
      if (dayIndex >= occupied.length) break;

      const colspan = Math.max(1, Number.parseInt($(cell).attr("colspan") ?? "1", 10) || 1);
      const rowspan = Math.max(1, Number.parseInt($(cell).attr("rowspan") ?? "1", 10) || 1);
      const assignedDays: number[] = [];
      for (let offset = 0; offset < colspan && dayIndex < occupied.length; offset += 1) {
        while (dayIndex < occupied.length && occupied[dayIndex]! > 0) dayIndex += 1;
        if (dayIndex < occupied.length) {
          assignedDays.push(dayIndex);
          occupied[dayIndex] = rowspan;
          dayIndex += 1;
        }
      }

      if (!$(cell).hasClass("appointment")) continue;
      const date = dayDates[assignedDays[0] ?? -1];
      if (!date) continue;
      const timePeriod = normalizeText($(cell).find(".timePeriod").first().text());
      const times = timePeriod.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/gu) ?? [];
      const startTime = times[0] ?? (rowTime === "all-day" ? "00:00" : rowTime);
      if (!/^\d{1,2}:\d{2}$/u.test(startTime)) continue;
      const startsAt = withTime(date, startTime);
      const explicitEnd = times[1];
      const endsAt = explicitEnd
        ? withTime(date, explicitEnd)
        : rowTime === "all-day"
          ? undefined
          : new Date(Date.parse(startsAt) + rowspan * 15 * 60_000).toISOString();
      // Room links precede the course link in CampusNet's timePeriod span.
      // The course's visible label is its code; its title attribute is the name.
      const content = $(cell).clone();
      content.find(".timePeriod").remove();
      const course =
        content.find("a.link").first().length > 0 ? content.find("a.link").first() : content.find("a[href]").first();
      const label = normalizeText(course.text());
      const title =
        normalizeText(course.attr("title") ?? "") || label || normalizeText(content.text()) || "Campus event";
      const code = label !== title && /^[A-Z0-9][A-Z0-9._/-]+$/iu.test(label) ? label : undefined;
      const rooms = $(cell)
        .find(".timePeriod a, .room, .location")
        .toArray()
        .map((node) => normalizeText($(node).text()))
        .filter(Boolean);
      const location = [...new Set(rooms)].join(" · ") || undefined;
      if (from && startsAt < new Date(from).toISOString()) continue;
      if (to && startsAt > new Date(to).toISOString()) continue;
      events.push({
        id: stableId([startsAt, endsAt, code, title, location]),
        code,
        title,
        startsAt,
        endsAt,
        location,
        kind: "Appointment",
      });
    }

    for (let index = 0; index < occupied.length; index += 1) {
      if (occupied[index]! > 0) occupied[index]! -= 1;
    }
  }

  return uniqueById(events).sort((left, right) => left.startsAt.localeCompare(right.startsAt));
}

function scheduleHeaderDate(value: string, anchor: Date): Date | null {
  const match = value.match(/\b(\d{1,2})\.(\d{1,2})\./u);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const candidates = [anchor.getFullYear() - 1, anchor.getFullYear(), anchor.getFullYear() + 1]
    .map((year) => validLocalDate(year, month, day))
    .filter((date): date is Date => date !== null);
  return (
    candidates.sort(
      (left, right) => Math.abs(left.getTime() - anchor.getTime()) - Math.abs(right.getTime() - anchor.getTime()),
    )[0] ?? null
  );
}

export function parseCoursesHtml(html: string): Course[] {
  const courses = tableRecords(html)
    .filter(({ cells }) => cells.length >= 2 && !cells.every((cell) => /course|module|status|term/i.test(cell)))
    .map(({ cells, headers }) => {
      const [first = "", second = "", ...rest] = cells;
      const column = (pattern: RegExp): string | undefined => {
        const index = headers.findIndex((header) => pattern.test(header));
        return index >= 0 ? cells[index] : undefined;
      };
      const looksLikeCode = /^[A-Z0-9][A-Z0-9._/-]{2,}$/u.test(first);
      const code =
        column(/(?:course|module).*(?:no|number|code)|^(?:no|number|code)$/i) ?? (looksLikeCode ? first : undefined);
      const title =
        column(/^(?:(?:course|module)(?:\s+(?:title|name))?|title|name)$/i) ??
        ((looksLikeCode ? second : first) || second);
      const creditsCell = column(/ects|credits?/i) ?? cells.find((cell) => /(?:ects|credits?)/i.test(cell));
      return {
        id: stableId([code, title, ...rest]),
        code,
        title,
        term: column(/semester|term/i) ?? cells.find((cell) => /spring|fall|autumn|summer|winter|20\d{2}/i.test(cell)),
        status: column(/status/i) ?? cells.find((cell) => /registered|completed|active|passed|failed/i.test(cell)),
        credits: creditsCell ? parseNumber(creditsCell) : undefined,
      };
    })
    .filter((course) => course.title.length > 2);
  return uniqueById(courses);
}

export function parseResultsHtml(html: string): StudyResult[] {
  const results = tableRecords(html)
    .filter(({ cells }) => cells.length >= 2 && !cells.every((cell) => /grade|result|module|course|ects/i.test(cell)))
    .map(({ cells, headers }) => {
      const [first = "", second = ""] = cells;
      const column = (pattern: RegExp): string | undefined => {
        const index = headers.findIndex((header) => pattern.test(header));
        return index >= 0 ? cells[index] : undefined;
      };
      const inferredCode = /^[A-Z0-9][A-Z0-9._/-]{2,}$/u.test(first) ? first : undefined;
      const code = column(/(?:course|module).*(?:no|number|code)|^(?:no|number|code)$/i) ?? inferredCode;
      const title =
        column(/^(?:(?:course|module)(?:\s+(?:title|name))?|title|name|requirement)$/i) ??
        ((code ? second : first) || second);
      const grade =
        column(/^(?:grade|mark|result)$/i) ||
        column(/^ects grade$/i) ||
        (headers.length === 0
          ? cells.find((cell) => /^(?:[1-5](?:[.,]\d)?|A[+-]?|B[+-]?|C[+-]?|D|E|F)$/iu.test(cell))
          : undefined);
      const creditsCell = column(/ects|credits?/i) ?? cells.find((cell) => /(?:ects|credits?)/i.test(cell));
      const dateCell = column(/date/i) ?? cells.find((cell) => parseDateToken(cell));
      return {
        id: stableId([code, title, grade, dateCell]),
        code,
        title,
        grade,
        credits: creditsCell ? parseNumber(creditsCell) : undefined,
        date: dateCell,
        status: column(/status/i) ?? cells.find((cell) => /passed|failed|registered|open|final/i.test(cell)),
      };
    })
    .filter(
      (result) =>
        result.title.length > 2 && Boolean(result.grade || result.credits != null || result.date || result.status),
    );
  return uniqueById(results);
}

function campusCellText($: ReturnType<typeof loadHtml>, cell: AnyNode | undefined): string {
  if (!cell) return "";
  const imageLabels = [
    ...new Set(
      $(cell)
        .find("img[alt], img[title]")
        .toArray()
        .flatMap((image) => [$(image).attr("alt"), $(image).attr("title")])
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const content = $(cell).clone();
  content.find("script, style").remove();
  content.find("br").replaceWith(" ");
  return normalizeText([content.text(), ...imageLabels].join(" "));
}

export function parseStudyResultsHtml(html: string): StudyResult[] {
  const $ = loadHtml(html);
  const table = $("table.students_results, table")
    .toArray()
    .find((candidate) => {
      const headings = normalizeText($(candidate).find("th").text());
      return /Credits/iu.test(headings) && /ECTS grade/iu.test(headings) && /Status/iu.test(headings);
    });
  if (!table) return [];

  const results: StudyResult[] = [];
  for (const row of directRows($, table)) {
    if ($(row).children("th").length > 0) continue;
    const cells = $(row).children("td").toArray();
    if (cells.length === 0) continue;
    const firstSpan = Number.parseInt($(cells[0]).attr("colspan") ?? "1", 10) || 1;
    if (cells.length === 1 || firstSpan >= 7) continue;

    const separateCode = firstSpan === 1 && cells.length >= 8;
    const offset = separateCode ? 1 : 0;
    const title = campusCellText($, cells[offset]);
    if (!title) continue;
    const date = campusCellText($, cells[1 + offset]) || undefined;
    const creditsText = campusCellText($, cells[2 + offset]);
    const accounted = campusCellText($, cells[3 + offset]) || undefined;
    const grade = campusCellText($, cells[4 + offset]) || undefined;
    const ectsGrade = campusCellText($, cells[5 + offset]) || undefined;
    const status = campusCellText($, cells[6 + offset]) || undefined;
    const className = $(cells[0]).attr("class") ?? "";
    const level = className.match(/level(\d+)/iu)?.[1];
    const hasResult = Boolean(date || creditsText || accounted || grade || ectsGrade || status);
    const code = separateCode
      ? campusCellText($, cells[0]) || undefined
      : hasResult
        ? title.match(/^[A-Z][A-Z0-9._/-]*\d[A-Z0-9._/-]*(?=\s+\S)/u)?.[0]
        : undefined;
    results.push({
      id: stableId(["study", code, title, date, grade, ectsGrade, status]),
      code,
      title,
      depth: level ? Number(level) : 0,
      kind: /^Sum\s/iu.test(title) ? "summary" : separateCode || hasResult ? "requirement" : "group",
      grade,
      ectsGrade,
      credits: creditsText ? parseNumber(creditsText) : undefined,
      accounted,
      date,
      status,
    });
  }
  return uniqueById(results);
}

export function parseCourseResultsHtml(html: string): CourseResult[] {
  const $ = loadHtml(html);
  const table = $("table")
    .toArray()
    .find((candidate) => {
      const labels = $(candidate)
        .find("td.tbsubhead, th")
        .toArray()
        .map((cell) => campusCellText($, cell));
      return ["Course name", "Final Grade", "ECTS grade", "Credits", "Status"].every((label) => labels.includes(label));
    });
  if (!table) return [];

  const rows = directRows($, table);
  const headerRow = rows.find((row) => {
    const cells = $(row).children("td, th").toArray();
    return cells.some((cell) => /^course\s+name$/iu.test(campusCellText($, cell)));
  });
  if (!headerRow) return [];
  const headers = $(headerRow)
    .children("td, th")
    .toArray()
    .map((cell) => campusCellText($, cell));
  const columnIndex = (pattern: RegExp): number => headers.findIndex((header) => pattern.test(header));
  const codeIndex = columnIndex(/^(?:no\.?|course\s+(?:no\.?|number|code)|code)$/iu);
  const titleIndex = columnIndex(/^course\s+name$/iu);
  const finalGradeIndex = columnIndex(/^final\s+grade$/iu);
  const ectsGradeIndex = columnIndex(/^ects\s+grade$/iu);
  const creditsIndex = columnIndex(/^credits?$/iu);
  const statusIndex = columnIndex(/^status$/iu);
  const cell = (row: AnyNode[], index: number): string | undefined => {
    const value = index >= 0 ? campusCellText($, row[index]) : "";
    return value || undefined;
  };

  return uniqueById(
    rows
      .filter((row) => row !== headerRow && $(row).children("th").length === 0)
      .map((row) => $(row).children("td").toArray())
      .map((row) => {
        const rawCode = cell(row, codeIndex);
        const code = rawCode && /^[A-Z0-9][A-Z0-9._/-]{2,}$/u.test(rawCode) ? rawCode : undefined;
        const title = cell(row, titleIndex) ?? (!code ? rawCode : undefined) ?? "";
        const finalGrade = cell(row, finalGradeIndex);
        const ectsGrade = cell(row, ectsGradeIndex);
        const creditsText = cell(row, creditsIndex);
        const status = cell(row, statusIndex);
        return {
          id: stableId(["course-result", code, title, finalGrade, ectsGrade, creditsText, status]),
          code,
          title,
          finalGrade,
          ectsGrade,
          credits: creditsText ? parseNumber(creditsText) : undefined,
          status,
        };
      })
      .filter((result) => result.title.length > 2),
  );
}

export function parseCourseResultsSemesterGpaHtml(html: string): number | undefined {
  const $ = loadHtml(html);
  for (const table of $("table").toArray()) {
    for (const row of directRows($, table)) {
      const cells = $(row).children("th, td").toArray();
      const labelIndex = cells.findIndex((cell) => /^semester\s+gpa$/iu.test(campusCellText($, cell)));
      if (labelIndex < 0) continue;
      for (const cell of cells.slice(labelIndex + 1)) {
        const value = parseNumber(campusCellText($, cell));
        if (value != null) return value;
      }
    }
  }
  return undefined;
}

export function parseExamResultsHtml(html: string): ExamResult[] {
  const $ = loadHtml(html);
  const table = $("table")
    .toArray()
    .find((candidate) => {
      const headings = $(candidate)
        .find("th")
        .toArray()
        .map((cell) => normalizeText($(cell).text()));
      return headings[0] === "Name" && headings[1] === "Date" && headings[2] === "Grade";
    });
  if (!table) return [];

  const results: ExamResult[] = [];
  for (const row of directRows($, table)) {
    if ($(row).children("th").length > 0) continue;
    const cells = $(row).children("td").toArray();
    if (cells.length < 3) continue;
    const name = $(cells[0]).clone();
    name.find("script, style").remove();
    name.find("br").replaceWith("\u001e");
    const lines = name.text().split("\u001e").map(normalizeText).filter(Boolean);
    const rawTitle = lines[0] ?? "";
    if (!rawTitle) continue;
    const code = rawTitle.match(/^[A-Z][A-Z0-9._/-]{2,}(?=\s+\S)/u)?.[0];
    const title = code ? rawTitle.slice(code.length).trim() : rawTitle;
    const details = normalizeText(lines.slice(1).join(" "));
    const weight = details.match(/\b\d+(?:[.,]\d+)?\s*%/u)?.[0];
    const assessment = normalizeText(weight ? details.replace(weight, "") : details) || undefined;
    const date = campusCellText($, cells[1]) || undefined;
    const result = campusCellText($, cells[2]) || undefined;
    const grade = campusCellText($, cells[3]) || undefined;
    results.push({
      id: stableId(["exam", code, title, assessment, weight, date, result, grade]),
      code,
      title,
      date,
      result,
      grade,
      assessment,
      weight,
    });
  }
  return uniqueById(results);
}

export function parseAcademicResultsHtml(html: string): AcademicResults {
  const $ = loadHtml(html);
  let completeGpa: number | undefined;
  let majorGpa: number | undefined;
  let reportedTotalCredits: number | undefined;

  $("table.students_results, table").each((_tableIndex, table) => {
    const rows = [
      ...$(table).children("tr").toArray(),
      ...$(table).children("thead, tbody, tfoot").children("tr").toArray(),
    ];
    for (const row of rows) {
      const cells = $(row).children("th, td").toArray();
      const label = normalizeText($(cells[0]).text());
      const value = normalizeText($(cells[1]).text());
      if (/^complete gpa$/iu.test(label)) completeGpa = parseNumber(value);
      if (/^gpa within the major$/iu.test(label)) majorGpa = parseNumber(value);
      if (/^(?:total|recorded) credits?$/iu.test(label)) reportedTotalCredits = parseNumber(value);
    }
  });

  const studyResults = parseStudyResultsHtml(html);
  const results = studyResults.length > 0 ? studyResults : parseResultsHtml(html);
  const rootSum = results.find((result) => result.kind === "summary" && result.depth === 0)?.credits;
  const summedCredits = results
    .filter((result) => result.kind !== "summary" && result.kind !== "group")
    .reduce((sum, result) => sum + (result.credits ?? 0), 0);
  const requiredCredits = parseNumber(
    normalizeText($("table.students_results").text()).match(/Credits required for graduation:\s*([\d.,]+)/iu)?.[1] ??
      "",
  );
  return {
    studyResults: results,
    courseResults: [],
    examResults: [],
    results,
    completeGpa,
    majorGpa,
    totalCredits: reportedTotalCredits ?? rootSum ?? (summedCredits > 0 ? summedCredits : undefined),
    requiredCredits,
  };
}
