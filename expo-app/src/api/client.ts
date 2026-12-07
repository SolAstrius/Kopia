import { fetch } from "expo/fetch";
import { campusNetAvailability } from "./campusnet-availability";
import { Platform } from "react-native";
import { diagnostics } from "@/diagnostics/client-log";
import { shouldAutoReportApiFailure } from "@/diagnostics/policy";
import { ApiError, apiBaseUrl, apiHostLabel } from "./base-url";
import { isNameResolutionFailure, withTransportRetries } from "./transport-retry";
import type { PublicationConfig } from "@/confessions/privacy-pass";
import type {
  CampusNetUser,
  Course,
  ScheduleEvent,
  SessionEnvelope,
  AcademicResults,
  CampusEvent,
  ChatMessage,
  Confession,
  Homework,
} from "@/api/types";

export { ApiError, apiBaseUrl } from "./base-url";

type ErrorBody = { error?: { code?: string; message?: string } };
type HealthEnvelope = { ok: boolean; service: string; time: string };
async function rawRequest<T>(
  path: string,
  options: RequestInit & { sessionToken?: string; timeoutMs?: number; retryTransport?: boolean } = {},
): Promise<T> {
  const { sessionToken, timeoutMs = 90_000, headers, signal: externalSignal, retryTransport, ...init } = options;
  const method = (init.method ?? "GET").toUpperCase();
  // Repeating a GET is harmless. Anything that can change server state — above
  // all a payment — is only retried when the caller opts in explicitly.
  const mayRetry = retryTransport ?? method === "GET";
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  const baseUrl = apiBaseUrl();
  const startedAt = Date.now();
  const operation = `${init.method ?? "GET"} ${path.split("?")[0]}`;
  const collectDiagnostics = !/^\/v1\/confessions(?:[/?]|$)/u.test(path);
  try {
    response = await withTransportRetries(
      () =>
        fetch(`${baseUrl}${path}`, {
          ...init,
          signal: controller.signal,
          headers: {
            accept: "application/json",
            ...(init.body ? { "content-type": "application/json" } : {}),
            ...(sessionToken ? { authorization: `Bearer ${sessionToken}` } : {}),
            ...headers,
          },
        }),
      {
        attempts: mayRetry ? 3 : 1,
        signal: controller.signal,
        onRetry: ({ attempt, delayMs, cause }) => {
          if (!collectDiagnostics) return;
          diagnostics.record("info", "api", "API transport retry scheduled", {
            operation,
            attempt,
            delayMs,
            resolverFailure: isNameResolutionFailure(cause),
            cause: cause instanceof Error ? cause.message : String(cause),
          });
        },
      },
    );
  } catch (cause) {
    const resolverFailure = isNameResolutionFailure(cause);
    const failureMeta = {
      operation,
      durationMs: Date.now() - startedAt,
      aborted: controller.signal.aborted,
      resolverFailure,
      apiHost: apiHostLabel(),
      cause: cause instanceof Error ? cause.message : String(cause),
    };
    if (collectDiagnostics) diagnostics.record("warn", "api", "API transport failed", failureMeta);
    if (collectDiagnostics && shouldAutoReportApiFailure(null, Boolean(externalSignal?.aborted))) {
      diagnostics.capture(new Error(`${operation} transport failed`), "api-transport", false, failureMeta);
    }
    if (externalSignal?.aborted) throw cause;
    if (controller.signal.aborted) {
      throw new ApiError(
        "KOPIA could not reach the server. Check your connection and try again.",
        0,
        "NETWORK_TIMEOUT",
      );
    }
    if (resolverFailure) {
      // A resolver failure is not a dead server: it is almost always the
      // network the phone is on. Say so, so the user stops retrying blindly.
      throw new ApiError(
        __DEV__
          ? `Cannot resolve the KOPIA API host (${apiHostLabel()}). Check Wi-Fi, Private DNS or VPN.`
          : "KOPIA cannot reach the network right now. Check your Wi-Fi or mobile data and try again.",
        0,
        "API_DNS_UNRESOLVED",
      );
    }
    const detail = cause instanceof Error ? cause.message : "CampusNet could not be reached.";
    throw new ApiError(
      __DEV__
        ? `${detail} KOPIA server: ${baseUrl}`
        : "KOPIA could not reach the server. Check your connection and try again.",
      0,
      "NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", cancel);
  }
  const body = (await response.json().catch(() => ({}))) as ErrorBody & T;
  if (collectDiagnostics) {
    diagnostics.record(
      response.ok ? "info" : "warn",
      "api",
      response.ok ? "API request completed" : "API request rejected",
      {
        operation,
        status: response.status,
        durationMs: Date.now() - startedAt,
        code: body.error?.code,
      },
    );
  }
  if (collectDiagnostics && shouldAutoReportApiFailure(response.status)) {
    diagnostics.capture(new Error(`${operation} failed with HTTP ${response.status}`), "api-response", false, {
      operation,
      status: response.status,
      durationMs: Date.now() - startedAt,
      code: body.error?.code,
    });
  }
  if (!response.ok) {
    const message =
      body.error?.code === "CAMPUSNET_PAGE_CHANGED"
        ? "CampusNet returned an incomplete page. Pull to refresh; if it keeps happening, reconnect CampusNet."
        : (body.error?.message ?? `CampusNet request failed (${response.status}).`);
    throw new ApiError(message, response.status, body.error?.code);
  }
  return body;
}

async function request<T>(
  path: string,
  options: RequestInit & { sessionToken?: string; timeoutMs?: number; availabilityProbe?: boolean } = {},
): Promise<T> {
  const { availabilityProbe, ...init } = options;
  const academic = /^\/v1\/(?:me|schedule|courses|results)(?:\?|$)/u.test(path);
  if (!academic) return rawRequest<T>(path, init);
  const attempt = campusNetAvailability.begin(availabilityProbe);
  if (attempt === null)
    throw new ApiError(
      "CampusNet is temporarily unavailable. Saved data remains available.",
      503,
      "CAMPUSNET_UNAVAILABLE",
    );
  try {
    const result = await rawRequest<T>(path, init);
    campusNetAvailability.success(attempt);
    return result;
  } catch (error) {
    if (!init.signal?.aborted) campusNetAvailability.failure(attempt, error);
    throw error;
  }
}

export const campusNetApi = {
  health() {
    return request<HealthEnvelope>("/health", { timeoutMs: 5_000 });
  },

  async login(username: string, password: string) {
    await request<HealthEnvelope>("/health", { timeoutMs: 5_000 });
    return request<SessionEnvelope<{ user: CampusNetUser }>>("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
      timeoutMs: 120_000,
    });
  },

  profile(sessionToken: string) {
    return request<SessionEnvelope<import("@/api/types").ServerProfile>>("/v1/profile", {
      sessionToken,
      timeoutMs: 15_000,
    });
  },
  updateProfile(sessionToken: string, chosenName: string) {
    return request<SessionEnvelope<import("@/api/types").ServerProfile>>("/v1/profile", {
      sessionToken,
      method: "PATCH",
      body: JSON.stringify({ chosenName }),
      timeoutMs: 15_000,
    });
  },

  registerPush(sessionToken: string, token: string, environment: string) {
    return request<{ data: { registered: boolean; pushConfigured: boolean } }>("/v1/notifications/device", {
      sessionToken,
      method: "POST",
      body: JSON.stringify({ token, environment }),
      timeoutMs: 15_000,
    });
  },
  removePush(sessionToken: string, token: string) {
    return request<void>("/v1/notifications/device", {
      sessionToken,
      method: "DELETE",
      body: JSON.stringify({ token }),
      timeoutMs: 15_000,
    });
  },
  me(sessionToken: string, availabilityProbe = false, signal?: AbortSignal) {
    // CampusNet itself can need close to 30 seconds to resume a saved HTML
    // session. Do not abort our bridge first and misreport that as an outage.
    return request<SessionEnvelope<CampusNetUser>>("/v1/me", {
      sessionToken,
      availabilityProbe,
      signal,
      timeoutMs: 45_000,
    });
  },

  logout(sessionToken: string) {
    return request<void>("/v1/auth/logout", { method: "POST", sessionToken });
  },

  schedule(sessionToken: string, from: Date, to: Date, signal?: AbortSignal) {
    const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    return request<SessionEnvelope<ScheduleEvent[]>>(`/v1/schedule?${query}`, { sessionToken, signal });
  },

  courses(sessionToken: string, signal?: AbortSignal) {
    return request<SessionEnvelope<Course[]>>("/v1/courses", { sessionToken, signal });
  },

  results(sessionToken: string, studyId?: string, signal?: AbortSignal) {
    const suffix = studyId ? `?study=${encodeURIComponent(studyId)}` : "";
    return request<SessionEnvelope<AcademicResults>>(`/v1/results${suffix}`, { sessionToken, signal });
  },

  homeworkMoodle(sessionToken: string, from: Date, to: Date, signal?: AbortSignal) {
    const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    return request<SessionEnvelope<Homework[]>>(`/v1/homework/moodle?${query}`, {
      sessionToken,
      signal,
      timeoutMs: 120_000,
    });
  },

  events() {
    return request<{ data: CampusEvent[] }>("/v1/events", { timeoutMs: 30_000 });
  },
  academicCalendar() {
    return request<{ data: import("@/api/types").AcademicCalendar }>("/v1/academic-calendar", { timeoutMs: 30_000 });
  },

  chat(sessionToken: string, before?: string, signal?: AbortSignal) {
    return request<SessionEnvelope<ChatMessage[]> & { nextCursor: string | null }>(
      `/v1/chat/messages${before ? `?before=${encodeURIComponent(before)}` : ""}`,
      { sessionToken, signal, timeoutMs: 15_000 },
    );
  },

  sendChat(sessionToken: string, body: string, requestId?: string, replyToId?: string) {
    return request<SessionEnvelope<ChatMessage>>("/v1/chat/messages", {
      method: "POST",
      sessionToken,
      body: JSON.stringify({ body, requestId, replyToId }),
      timeoutMs: 15_000,
    });
  },

  anonymousConfessionSession() {
    return request<{ data: { token: string } }>("/v1/confessions/session", { method: "POST", timeoutMs: 15_000 });
  },

  confessions(sessionToken: string, before?: string, signal?: AbortSignal) {
    return request<SessionEnvelope<Confession[]> & { nextCursor: string | null }>(
      `/v1/confessions${before ? `?before=${encodeURIComponent(before)}` : ""}`,
      { sessionToken, signal, timeoutMs: 15_000 },
    );
  },

  confessionPublication() {
    return request<{ data: PublicationConfig }>("/v1/confessions/publication", { timeoutMs: 15_000 });
  },
  issueConfessionTokens(sessionToken: string, day: string, requests: [string, string]) {
    return rawRequest<{ data: { responses: [string, string] } }>("/v1/confessions/publication/tokens", {
      method: "POST",
      sessionToken,
      body: JSON.stringify({ day, requests }),
      timeoutMs: 15_000,
      retryTransport: true,
    });
  },
  postConfession(token: string, body: string) {
    return rawRequest<{ data: Confession }>("/v1/confessions/publish", {
      method: "POST",
      credentials: "omit",
      body: JSON.stringify({ token, body }),
      timeoutMs: 15_000,
      retryTransport: true,
    });
  },
  transit() {
    return request<{ data: import("@/api/types").TransitBoard }>("/v1/transit?mode=all", { timeoutMs: 15_000 });
  },
  dining() {
    return request<{ data: import("@/api/types").DiningMenu }>("/v1/dining", { timeoutMs: 30_000 });
  },
  createEvent(
    sessionToken: string,
    input: { title: string; category?: string; startsAt: string; location?: string; url?: string },
  ) {
    return request<SessionEnvelope<CampusEvent>>("/v1/events", {
      method: "POST",
      sessionToken,
      body: JSON.stringify(input),
      timeoutMs: 15_000,
    });
  },
};

if (__DEV__ && Platform.OS !== "web") {
  void campusNetApi.health().then(
    () => console.info(`[KOPIA] CampusNet bridge ready at ${apiBaseUrl()}`),
    (error: unknown) =>
      console.warn(
        `[KOPIA] CampusNet bridge unavailable at ${apiBaseUrl()}`,
        error instanceof Error ? error.message : error,
      ),
  );
}
