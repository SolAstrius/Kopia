import { createHash } from "node:crypto";
import * as cheerio from "cheerio";
import makeFetchCookie from "fetch-cookie";
import { CookieJar } from "tough-cookie";
import { auditedFetch } from "./audit.js";
import type { MoodleSessionPayload } from "./app-store.js";
import {
  CampusNetPageChangedError,
  CampusNetUnavailableError,
  InvalidCredentialsError,
  SessionExpiredError,
} from "./errors.js";
import { normalizeText } from "./html.js";
import type { Homework } from "./models.js";

const MOODLE_ROOT = "https://elearning.constructor.university";
const MOODLE_HOST = new URL(MOODLE_ROOT).hostname;
const REQUEST_TIMEOUT_MS = Math.min(
  Math.max(Number(process.env.MOODLE_REQUEST_TIMEOUT_MS ?? "30000") || 30_000, 5_000),
  60_000,
);
const DEFAULT_HISTORY_MONTHS = Math.min(Math.max(Number(process.env.MOODLE_HISTORY_MONTHS ?? "24") || 24, 1), 60);
const DEFAULT_FUTURE_MONTHS = Math.min(Math.max(Number(process.env.MOODLE_FUTURE_MONTHS ?? "6") || 6, 0), 24);
const HTML_HEADERS = {
  accept: "text/html,application/xhtml+xml",
  "accept-language": "en-US,en;q=0.9",
  "user-agent": "CampusPlus/1.0 Moodle compatibility adapter",
} as const;

type LoadedPage = { html: string; url: string };
type MoodleAssignmentDetails = Pick<
  Homework,
  | "course"
  | "submissionStatus"
  | "gradingStatus"
  | "grade"
  | "pointsAwarded"
  | "pointsPossible"
  | "description"
  | "files"
  | "feedback"
>;

function officialMoodleUrl(value: string, base?: string, feature = "page"): string {
  const url = new URL(value, base);
  if (url.protocol !== "https:" || url.hostname !== MOODLE_HOST) {
    throw new CampusNetPageChangedError(`Moodle ${feature}`, `Unexpected destination: ${url.hostname}`);
  }
  return url.toString();
}

function stableId(parts: string[]): string {
  return createHash("sha256").update(parts.join("\u001f")).digest("hex").slice(0, 24);
}

function dateFromElement(event: cheerio.Cheerio<any>): string | undefined {
  const time = event.is("time[datetime]")
    ? event.attr("datetime")
    : event.find("time[datetime]").first().attr("datetime");
  if (time && !Number.isNaN(Date.parse(time))) return new Date(time).toISOString();
  const timestamp =
    event.attr("data-timestamp") ??
    event.find("[data-timestamp]").first().attr("data-timestamp") ??
    event.parents("[data-timestamp], [data-day-timestamp]").first().attr("data-timestamp") ??
    event.parents("[data-day-timestamp]").first().attr("data-day-timestamp");
  if (timestamp && /^\d{10,13}$/u.test(timestamp)) {
    const value = Number(timestamp) * (timestamp.length === 10 ? 1_000 : 1);
    return new Date(value).toISOString();
  }
  const text = normalizeText(event.text());
  const named = text.match(/(?:due|deadline)\s*:?\s*(.+?)(?=$|\s{2,})/iu)?.[1]?.trim();
  const parsed = named ? Date.parse(named) : Number.NaN;
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

function dateAtStartOfMonth(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), 1));
}

function addMonths(value: Date, months: number): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + months, 1));
}

function calendarMonths(from: Date, to: Date): Date[] {
  const first = dateAtStartOfMonth(from),
    last = dateAtStartOfMonth(to);
  const months: Date[] = [];
  for (let month = first; month <= last; month = addMonths(month, 1)) months.push(month);
  return months;
}

function statusRows($: cheerio.CheerioAPI): Map<string, string> {
  const rows = new Map<string, string>();
  $("table tr").each((_index, row) => {
    const label = normalizeText($(row).find("th").first().text()).replace(/:$/u, "").toLocaleLowerCase("en");
    const cell = $(row).children("td").last();
    const value = /^feedback(?: comments?)?$/u.test(label) ? feedbackText(cell) : normalizeText(cell.text());
    if (label && value) rows.set(label, value);
  });
  return rows;
}

function feedbackText(cell: cheerio.Cheerio<any>): string {
  const full = cell.find(".fullcomment").first();
  const content = (full.length ? full : cell).clone();
  const text = feedbackContentText(content);
  // Some Moodle feedback plugins place escaped HTML in the text of the cell.
  // Decode the markup while keeping the teacher's plain-text line breaks.
  const decoded = /<\/?(?:a|b|blockquote|br|div|em|i|li|ol|p|span|strong|ul)(?=[\s/>])/iu.test(text)
    ? feedbackContentText(cheerio.load(text, {}, false).root())
    : text;
  const comment = decoded.split(/\n+/u).map(normalizeText).filter(Boolean).join("\n");
  // When Moodle emits its truncated preview as plain text, drop it only if
  // the following complete comment begins with that same text.
  const repeated = comment.match(/^([\s\S]+?)(?:\.{3}|…)\s*\n([\s\S]+)$/u);
  if (repeated && normalizeText(repeated[2]!).startsWith(normalizeText(repeated[1]!))) return repeated[2]!;
  return comment;
}

function feedbackContentText(content: cheerio.Cheerio<any>): string {
  content
    .find(
      ".shortcomment, .comment-link, .sr-only, .visually-hidden, [hidden], [aria-hidden='true'], i.icon, button, script, style",
    )
    .remove();
  content.find("br").replaceWith("\n");
  content.find("li").prepend("\n• ");
  content.find("p, li, div, blockquote, h1, h2, h3, pre, tr").append("\n");
  return content.text();
}

function pointValues(grade: string | undefined): Pick<Homework, "pointsAwarded" | "pointsPossible"> {
  if (!grade) return {};
  const match = grade.replace(/,/gu, ".").match(/(-?\d+(?:\.\d+)?)\s*(?:\/|out of)\s*(-?\d+(?:\.\d+)?)/iu);
  return match ? { pointsAwarded: Number(match[1]), pointsPossible: Number(match[2]) } : {};
}

function courseName($: cheerio.CheerioAPI): string | undefined {
  const breadcrumb = $(
    "#page-navbar .breadcrumb a[href*='/course/view.php'], .breadcrumb a[href*='/course/view.php']",
  ).last();
  const shortName = normalizeText(breadcrumb.attr("title") ?? breadcrumb.attr("aria-label") ?? breadcrumb.text());
  // Moodle shortens narrow breadcrumb labels with an ellipsis. The page heading
  // is the unabridged course title on the assignment's own page.
  const heading = normalizeText($("#page-header h1, h1").first().text());
  return /(?:…|\.\.\.)$/u.test(shortName) ? heading || shortName : shortName || heading || undefined;
}

/** Extract only the logged-in student's own assignment metadata and feedback. */
export function parseMoodleAssignmentDetailsHtml(html: string): MoodleAssignmentDetails {
  const $ = cheerio.load(html);
  const rows = statusRows($);
  const grade = rows.get("grade");
  const feedback = rows.get("feedback comments") ?? rows.get("feedback comment") ?? rows.get("feedback");
  const course = courseName($);
  const description =
    normalizeText(
      $("#intro .no-overflow, #intro, [data-region='activity-description'], .activity-description").first().text(),
    ) || undefined;
  const files = new Map<string, { name: string; url: string }>();
  $(
    "a[href*='/pluginfile.php/'], .filemanager a[href], .attachments a[href], [data-region='activity-attachments'] a[href], .activity-attachments a[href]",
  ).each((_index, link) => {
    const anchor = $(link);
    const href = anchor.attr("href");
    if (!href) return;
    try {
      const url = officialMoodleUrl(href, MOODLE_ROOT, "assignment file");
      const fallback = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).at(-1) ?? "Attachment");
      const name =
        normalizeText(anchor.attr("download") ?? anchor.find(".fp-filename").text() ?? anchor.text()) || fallback;
      files.set(url, { name, url });
    } catch {
      // Ignore unrelated or externally hosted links in the assignment description.
    }
  });
  return {
    course,
    submissionStatus: rows.get("submission status"),
    gradingStatus: rows.get("grading status"),
    grade,
    ...pointValues(grade),
    description,
    files: files.size ? [...files.values()] : undefined,
    feedback,
  };
}

/** Parse only activity links, never ordinary calendar events such as lectures. */
export function parseMoodleHomeworkHtml(
  html: string,
  pageUrl = `${MOODLE_ROOT}/calendar/view.php?view=upcoming`,
  now = Date.now(),
): Homework[] {
  const $ = cheerio.load(html);
  const homework: Homework[] = [];
  $("a[href*='/mod/assign/view.php'], a[href*='/mod/quiz/view.php']").each((_index, link) => {
    const anchor = $(link);
    const href = anchor.attr("href");
    if (!href) return;
    const activityUrl = officialMoodleUrl(href, pageUrl, "assignment link");
    const kind: Homework["kind"] = new URL(activityUrl).pathname.includes("/mod/quiz/") ? "quiz" : "assignment";
    const event = anchor
      .closest("[data-eventid], [data-event-id], .event, .calendar_event, [data-day-timestamp], li, tr, article")
      .first();
    const dueAt = dateFromElement(event.length ? event : anchor.parent());
    if (!dueAt) return;
    const title = (normalizeText(anchor.text()) || normalizeText(anchor.attr("title") ?? "")).replace(
      /\s+is due$/iu,
      "",
    );
    if (!title) return;
    const course =
      normalizeText(event.find(".course, [data-region='event-course-name'], .event-course").first().text()) ||
      undefined;
    const closeCandidate = event.find("time[datetime]").eq(1).attr("datetime");
    const closeAt =
      closeCandidate && !Number.isNaN(Date.parse(closeCandidate)) ? new Date(closeCandidate).toISOString() : undefined;
    homework.push({
      id: `moodle:${stableId([activityUrl])}`,
      source: "moodle",
      title,
      course,
      dueAt,
      closeAt,
      status: closeAt && Date.parse(closeAt) < now ? "closed" : Date.parse(dueAt) < now ? "overdue" : "upcoming",
      kind,
      webUrl: activityUrl,
    });
  });
  return [...new Map(homework.map((item) => [item.id, item])).values()].sort((left, right) =>
    left.dueAt.localeCompare(right.dueAt),
  );
}

export class MoodleClient {
  private readonly fetch: typeof globalThis.fetch;

  private constructor(
    private readonly jar: CookieJar,
    private readonly username: string,
  ) {
    this.fetch = makeFetchCookie(globalThis.fetch, jar);
  }

  static async login(username: string, password: string): Promise<MoodleClient> {
    const client = new MoodleClient(new CookieJar(), username);
    const login = await client.get("/login/index.php");
    const $ = cheerio.load(login.html);
    const form = $("form#login, form.login-form").first();
    if (!form.length) throw new CampusNetPageChangedError("Moodle login form");
    const fields = new URLSearchParams();
    form.find("input[name]").each((_index, input) => {
      const element = $(input);
      const name = element.attr("name");
      if (name) fields.set(name, element.attr("value") ?? "");
    });
    fields.set("username", username);
    fields.set("password", password);
    const action = officialMoodleUrl(form.attr("action") ?? login.url, login.url, "login");
    const response = await client.request(action, {
      method: "POST",
      headers: {
        ...HTML_HEADERS,
        "content-type": "application/x-www-form-urlencoded",
        origin: MOODLE_ROOT,
        referer: login.url,
      },
      body: fields,
    });
    const page = { html: await response.text(), url: response.url };
    const result = cheerio.load(page.html);
    if (new URL(page.url).pathname.includes("/login/") || result("input[type='password']").length > 0) {
      throw new InvalidCredentialsError("Moodle rejected the CampusNet username or password.");
    }
    return client;
  }

  static async resume(payload: MoodleSessionPayload): Promise<MoodleClient> {
    const client = new MoodleClient(CookieJar.deserializeSync(payload.cookieJar), payload.username);
    const page = await client.get("/my/");
    if (new URL(page.url).pathname.includes("/login/")) {
      throw new SessionExpiredError("The Moodle session has expired.");
    }
    return client;
  }

  sessionPayload(): MoodleSessionPayload {
    const cookieJar = this.jar.serializeSync();
    if (!cookieJar) throw new SessionExpiredError("The Moodle session could not be saved.");
    return { cookieJar, issuedAt: Date.now(), username: this.username };
  }

  async homework(from?: string, to?: string): Promise<Homework[]> {
    const now = Date.now();
    const first = from ? new Date(from) : addMonths(new Date(), -DEFAULT_HISTORY_MONTHS);
    const last = to ? new Date(to) : addMonths(new Date(), DEFAULT_FUTURE_MONTHS);
    if (Number.isNaN(first.valueOf()) || Number.isNaN(last.valueOf()) || first > last) {
      throw new CampusNetPageChangedError("Moodle calendar range", "Invalid date range.");
    }
    const months = calendarMonths(first, last);
    if (months.length > 60) throw new CampusNetPageChangedError("Moodle calendar range", "Request up to 60 months.");
    const all: Homework[] = [];
    for (const month of months) {
      const timestamp = Math.floor(month.valueOf() / 1_000);
      const page = await this.get(`/calendar/view.php?view=month&time=${timestamp}`);
      if (new URL(page.url).pathname.includes("/login/"))
        throw new SessionExpiredError("The Moodle session has expired.");
      all.push(...parseMoodleHomeworkHtml(page.html, page.url, now));
    }
    const min = first.valueOf(),
      max = last.valueOf();
    const selected = [...new Map(all.map((item) => [item.id, item])).values()]
      .filter((item) => Date.parse(item.dueAt) >= min && Date.parse(item.dueAt) <= max)
      .sort((left, right) => left.dueAt.localeCompare(right.dueAt));
    const enriched: Homework[] = [];
    for (const item of selected) {
      enriched.push(item.kind === "assignment" ? { ...item, ...(await this.assignmentDetails(item)) } : item);
    }
    return enriched;
  }

  private async assignmentDetails(homework: Homework): Promise<MoodleAssignmentDetails> {
    if (!homework.webUrl) return {};
    const page = await this.get(homework.webUrl);
    if (new URL(page.url).pathname.includes("/login/"))
      throw new SessionExpiredError("The Moodle session has expired.");
    return parseMoodleAssignmentDetailsHtml(page.html);
  }

  private async get(path: string): Promise<LoadedPage> {
    const url = path.startsWith("http") ? path : new URL(path, MOODLE_ROOT).toString();
    const response = await this.request(url);
    return { html: await response.text(), url: response.url };
  }

  private async request(initialUrl: string, init: RequestInit = {}): Promise<Response> {
    let url = officialMoodleUrl(initialUrl);
    let method = init.method ?? "GET";
    for (let redirects = 0; redirects < 8; redirects += 1) {
      let response: Response;
      try {
        response = await auditedFetch(this.fetch, "moodle", `${method} ${new URL(url).pathname}`, url, {
          ...(redirects === 0 ? init : {}),
          method,
          redirect: "manual",
          headers: { ...HTML_HEADERS, ...(redirects === 0 ? init.headers : {}) },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch {
        throw new CampusNetUnavailableError();
      }
      if (response.status >= 300 && response.status <= 399) {
        const location = response.headers.get("location");
        if (!location) throw new CampusNetPageChangedError("Moodle redirect", `${response.status} without Location.`);
        url = officialMoodleUrl(location, url, "redirect");
        if (response.status !== 307 && response.status !== 308) method = "GET";
        continue;
      }
      if (response.status >= 500 || response.status === 429) throw new CampusNetUnavailableError();
      if (!response.ok) throw new CampusNetPageChangedError("Moodle page", `${response.status} ${response.statusText}`);
      officialMoodleUrl(response.url, undefined, "response");
      return response;
    }
    throw new CampusNetPageChangedError("Moodle redirect", "Too many redirects.");
  }
}
