import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

export type AuditSystem = "campusplus" | "campusnet" | "moodle" | "teams" | "secanda" | "vbn" | "scolarest" | "openai";
export type AuditSubject = { kind: "campusnet" | "secanda"; id: string };
export type AuditContext = {
  requestId: string;
  subject?: AuditSubject;
  persist: boolean;
};

export type AuditEvent = {
  id: string;
  requestId: string;
  system: AuditSystem;
  operation: string;
  method: string;
  requestUrl: string;
  responseUrl?: string;
  status?: number;
  durationMs: number;
  occurredAt: number;
  subject?: AuditSubject;
  responseHeaders?: Array<[string, string]>;
  responseBody?: {
    encoding: "utf8" | "base64";
    data: string;
    /** Bytes observed while capturing the prefix. A truncated stream can be larger. */
    byteLength: number;
    /** Set when `data` holds only the retained prefix of a larger body. */
    truncated?: true;
  };
  error?: { name: string; message: string };
};

/**
 * Upper bound on the response bytes kept per audit event. Bodies here are
 * whole CampusNet HTML pages and campus PDFs, so storing them intact grew the
 * database by roughly 800 MB a day. The retained prefix stays large enough to
 * show the page shape that a parser failure needs while bounding disk growth.
 */
export const AUDIT_BODY_LIMIT_BYTES = 16 * 1024;

type Recorder = (event: AuditEvent) => void | Promise<void>;

const contextStorage = new AsyncLocalStorage<AuditContext>();
let recorder: Recorder | undefined;
let capturePayloads = false;

export function configureAuditRecorder(value: Recorder, options: { capturePayloads?: boolean } = {}): void {
  recorder = value;
  capturePayloads = options.capturePayloads === true;
}

export function newAuditContext(): AuditContext {
  return { requestId: randomUUID(), persist: true };
}

export function withAuditContext<T>(context: AuditContext, work: () => T): T {
  return contextStorage.run(context, work);
}

export function setAuditSubject(subject: AuditSubject): void {
  const context = contextStorage.getStore();
  if (context) context.subject = subject;
}

/** Disable diagnostic persistence for the remainder of the current request. */
export function disableAuditPersistence(): void {
  const context = contextStorage.getStore();
  if (context) context.persist = false;
}

const REDACTED = "[redacted]";

/** Field and parameter names whose values are credentials: anything ending in token, secret or password. */
const SECRET_NAME = String.raw`[\w-]*(?:token|secret|password)|authorization|cookie|code_?verifier|qr_?payload|api_?key`;
const SECRET_JSON_FIELD = new RegExp(String.raw`("(?:${SECRET_NAME})"\s*:\s*)"(?:[^"\\]|\\.)*(?:"|\\?$)`, "giu");
const SECRET_FORM_FIELD = new RegExp(String.raw`((?:^|[?&;\s])(?:${SECRET_NAME})=)[^&;\s"'<]*`, "giu");
/** OAuth authorization codes and state travel as URL parameters. */
const SECRET_URL_PARAMETER = /([?&#;](?:code|state|session_state)=)[^&;\s"'<#]*/giu;
/** KOPIA's own opaque tokens and JSON Web Tokens, wherever they appear. */
const SECRET_VALUE = /\bkp1\.[\w-]+\.[\w.-]+|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/gu;
const SECRET_HEADER = /^(?:authorization|cookie|proxy-authorization|x-api-key)$/iu;

/**
 * Removes credentials before an event is persisted: session and OAuth tokens,
 * passwords, client secrets and cookie values. Field names, structure and all
 * other content stay intact, so a stored event still shows what happened.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(SECRET_JSON_FIELD, `$1"${REDACTED}"`)
    .replace(SECRET_FORM_FIELD, `$1${REDACTED}`)
    .replace(SECRET_URL_PARAMETER, `$1${REDACTED}`)
    .replace(SECRET_VALUE, REDACTED);
}

function redactHeader(name: string, value: string): string {
  const lower = name.toLowerCase();
  if (lower === "set-cookie") return value.replace(/^([^=;]*=)[^;]*/u, `$1${REDACTED}`);
  if (SECRET_HEADER.test(lower)) return REDACTED;
  return lower === "location" || lower === "content-location" ? redactSecrets(value) : value;
}

function responseHeaders(headers: Headers): Array<[string, string]> {
  const values = [...headers.entries()].filter(([name]) => name.toLowerCase() !== "set-cookie");
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === "function") {
    for (const value of getSetCookie.call(headers)) values.push(["set-cookie", value]);
  }
  return values.map(([name, value]) => [name, redactHeader(name, value)]);
}

function errorShape(cause: unknown): { name: string; message: string } {
  return cause instanceof Error
    ? { name: cause.name, message: cause.message }
    : { name: "Error", message: String(cause) };
}

function auditUrl(value: string): string {
  if (capturePayloads) return redactSecrets(value);
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "[invalid URL]";
  }
}

async function emit(event: Omit<AuditEvent, "id" | "requestId" | "subject">): Promise<void> {
  if (!recorder) return;
  const context = contextStorage.getStore();
  if (context?.persist === false) return;
  try {
    await recorder({
      ...event,
      requestUrl: auditUrl(event.requestUrl),
      ...(event.responseUrl === undefined ? {} : { responseUrl: auditUrl(event.responseUrl) }),
      ...(event.error
        ? { error: { name: event.error.name, message: capturePayloads ? redactSecrets(event.error.message) : "" } }
        : {}),
      id: randomUUID(),
      requestId: context?.requestId ?? randomUUID(),
      subject: context?.subject,
    });
  } catch (cause) {
    // Diagnostics must never turn a successful campus operation into a failed one.
    console.error("CampusPlus audit write failed.", errorShape(cause));
  }
}

export async function captureResponse(
  system: AuditSystem,
  operation: string,
  method: string,
  requestUrl: string,
  response: Response,
  startedAt: number,
): Promise<void> {
  if (!recorder || contextStorage.getStore()?.persist === false) return;
  try {
    await emit({
      system,
      operation,
      method,
      requestUrl,
      responseUrl: response.url || requestUrl,
      status: response.status,
      durationMs: Date.now() - startedAt,
      occurredAt: startedAt,
      ...(capturePayloads
        ? { responseHeaders: responseHeaders(response.headers), responseBody: await captureBodyPrefix(response) }
        : {}),
    });
  } catch (cause) {
    console.error("CampusPlus audit response capture failed.", errorShape(cause));
  }
}

async function captureBodyPrefix(response: Response): Promise<AuditEvent["responseBody"]> {
  const reader = response.clone().body?.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  if (reader) {
    try {
      while (byteLength <= AUDIT_BODY_LIMIT_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value.subarray(0, AUDIT_BODY_LIMIT_BYTES - byteLength));
        byteLength += value.byteLength;
      }
    } finally {
      // The other branch belongs to the caller, so awaiting cancellation can stall it.
      void reader.cancel().catch(() => undefined);
    }
  }
  const retained = Buffer.concat(chunks);
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const textual = /(?:json|text|html|xml|javascript|x-www-form-urlencoded)/u.test(contentType);
  return {
    encoding: textual ? "utf8" : "base64",
    data: textual ? redactSecrets(retained.toString("utf8")) : retained.toString("base64"),
    byteLength,
    ...(byteLength > AUDIT_BODY_LIMIT_BYTES ? { truncated: true as const } : {}),
  };
}

export async function captureFailure(
  system: AuditSystem,
  operation: string,
  method: string,
  requestUrl: string,
  cause: unknown,
  startedAt: number,
): Promise<void> {
  await emit({
    system,
    operation,
    method,
    requestUrl,
    durationMs: Date.now() - startedAt,
    occurredAt: startedAt,
    error: errorShape(cause),
  });
}

export async function auditedFetch(
  fetcher: typeof globalThis.fetch,
  system: Exclude<AuditSystem, "campusplus">,
  operation: string,
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const startedAt = Date.now();
  const method = options.method?.toUpperCase() ?? "GET";
  try {
    const response = await fetcher(url, options);
    await captureResponse(system, operation, method, url, response, startedAt);
    return response;
  } catch (cause) {
    await captureFailure(system, operation, method, url, cause, startedAt);
    throw cause;
  }
}
