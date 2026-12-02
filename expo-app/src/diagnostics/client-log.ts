import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import { fetch } from "expo/fetch";
import { cacheStorage as AsyncStorage } from "@/cache/cache-storage";
import { AppState, Platform } from "react-native";
import { apiBaseUrl, apiHostLabel } from "@/api/base-url";
import { redactDiagnosticMeta, redactDiagnosticText } from "./redaction";

export type DiagnosticLogEntry = {
  at: number;
  level: "info" | "warn" | "error";
  category: string;
  message: string;
  meta?: Record<string, unknown>;
};

type StoredDiagnosticLogEntry = DiagnosticLogEntry & { uploadable?: boolean };

type QueuedReport = {
  clientReportId: string;
  kind: "shake" | "automatic" | "crash";
  reason: string;
  fingerprint?: string;
  occurredAt: number;
  expiresAt: number;
  attempts: number;
  entries: DiagnosticLogEntry[];
};

const ENTRIES_KEY = "kopia.diagnostics.entries.v2";
const REPORTS_KEY = "kopia.diagnostics.reports.v2";
const INSTALLATION_KEY = "kopia.diagnostics.installation.v1";
const MAX_ENTRIES = 200;
const MAX_REPORTS = 20;
const RETENTION_MS = 7 * 86_400_000;
const entries: StoredDiagnosticLogEntry[] = [];
const sessionId = Crypto.randomUUID();
const recentFingerprints = new Map<string, number>();
let currentTokens: string[] = [];
let loggingInstalled = false;
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let storageChain = Promise.resolve();
let flushPromise: Promise<Map<string, string>> | null = null;
let nativeCrashImportPromise: Promise<boolean> | null = null;
let cloudDiagnosticsEnabled = false;

function parseArray<T>(value: string | null): T[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function persistEntries(): void {
  storageChain = storageChain
    .then(() => AsyncStorage.setItem(ENTRIES_KEY, JSON.stringify(entries)))
    .catch(() => undefined);
}

async function hydrate(): Promise<void> {
  if (hydrated) return;
  if (!hydratePromise) {
    hydratePromise = (async () => {
      const stored = parseArray<StoredDiagnosticLogEntry>(await AsyncStorage.getItem(ENTRIES_KEY));
      const merged = [...stored, ...entries]
        .filter((entry) => entry && Number.isFinite(entry.at) && typeof entry.message === "string")
        .sort((left, right) => left.at - right.at)
        .slice(-MAX_ENTRIES);
      entries.splice(0, entries.length, ...merged);
      hydrated = true;
      persistEntries();
    })().catch(() => {
      hydrated = true;
    });
  }
  await hydratePromise;
}

async function installationId(): Promise<string> {
  const existing = await AsyncStorage.getItem(INSTALLATION_KEY).catch(() => null);
  if (existing) return existing;
  const created = Crypto.randomUUID();
  await AsyncStorage.setItem(INSTALLATION_KEY, created).catch(() => undefined);
  return created;
}

function releaseInfo() {
  return {
    appVersion: Constants.expoConfig?.version ?? "unknown",
    buildVersion: Constants.nativeBuildVersion ?? "dev",
    executionEnvironment: Constants.executionEnvironment,
    // Null outside Expo Go, which is every build we ship. Kept for continuity
    // with older reports; it is metadata, never an error signal.
    appOwnership: Constants.appOwnership ?? "unknown",
    isDevice: Device.isDevice,
    // Field reports previously identified themselves only as `1.0.0 (dev)`,
    // which cannot distinguish build channel, API host or diagnostic flags.
    // Without these, two materially different builds look identical in triage.
    apiHost: apiHostLabel(),
    buildProfile: process.env.EXPO_PUBLIC_BUILD_PROFILE ?? "local",
    commit: process.env.EXPO_PUBLIC_COMMIT ?? "unknown",
    runtimeVersion:
      typeof Constants.expoConfig?.runtimeVersion === "string" ? Constants.expoConfig.runtimeVersion : undefined,
    debugBuild: __DEV__,
  };
}

async function queuedReports(): Promise<QueuedReport[]> {
  const now = Date.now();
  return parseArray<QueuedReport>(await AsyncStorage.getItem(REPORTS_KEY))
    .filter((report) => report && report.expiresAt > now)
    .slice(-MAX_REPORTS);
}

async function saveReports(reports: QueuedReport[]): Promise<void> {
  await AsyncStorage.setItem(REPORTS_KEY, JSON.stringify(reports.slice(-MAX_REPORTS)));
}

async function enqueueReport(report: QueuedReport): Promise<void> {
  await hydrate();
  const reports = await queuedReports();
  const index = reports.findIndex((item) => item.clientReportId === report.clientReportId);
  if (index >= 0) reports[index] = report;
  else reports.push(report);
  await saveReports(reports);
}

function errorDetails(error: unknown): { message: string; name?: string; stack?: string } {
  if (error instanceof Error) return { message: error.message, name: error.name, stack: error.stack };
  return { message: String(error) };
}

function fingerprint(category: string, details: ReturnType<typeof errorDetails>): string {
  const firstFrame = details.stack?.split("\n").find((line) => line.includes(" at ")) ?? "";
  return `${category}:${details.name ?? "Error"}:${details.message}:${firstFrame}`.slice(0, 1_000);
}

export const diagnostics = {
  record(level: DiagnosticLogEntry["level"], category: string, message: string, meta?: Record<string, unknown>) {
    entries.push({
      at: Date.now(),
      level,
      category: redactDiagnosticText(category).slice(0, 64),
      message: redactDiagnosticText(message),
      uploadable: cloudDiagnosticsEnabled,
      ...(meta ? { meta: redactDiagnosticMeta(meta) as Record<string, unknown> } : {}),
    });
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    persistEntries();
  },
  snapshot(): DiagnosticLogEntry[] {
    return entries.map(({ uploadable: _uploadable, ...entry }) => ({
      ...entry,
      meta: entry.meta ? { ...entry.meta } : undefined,
    }));
  },
  capture(error: unknown, category: string, fatal = false, meta?: Record<string, unknown>): void {
    const details = errorDetails(error);
    const key = fingerprint(category, details);
    const now = Date.now();
    diagnostics.record("error", category, details.message, {
      name: details.name,
      stack: details.stack,
      fatal,
      ...meta,
    });
    if (!cloudDiagnosticsEnabled) return;
    if ((recentFingerprints.get(key) ?? 0) > now - 60_000) return;
    recentFingerprints.set(key, now);
    void (async () => {
      await hydrate();
      await enqueueReport({
        clientReportId: Crypto.randomUUID(),
        kind: fatal ? "crash" : "automatic",
        reason: category,
        fingerprint: key,
        occurredAt: now,
        expiresAt: now + RETENTION_MS,
        attempts: 0,
        entries: uploadableSnapshot(),
      });
      if (currentTokens.length > 0) await flushDiagnosticReports(currentTokens);
    })().catch(() => undefined);
  },
};

function uploadableSnapshot(): DiagnosticLogEntry[] {
  return entries
    .filter((entry) => entry.uploadable === true)
    .map(({ uploadable: _uploadable, ...entry }) => ({ ...entry, meta: entry.meta ? { ...entry.meta } : undefined }));
}

export function installDiagnosticLogging(): void {
  if (loggingInstalled) return;
  loggingInstalled = true;
  void hydrate();
  const originalWarn = console.warn.bind(console);
  const originalError = console.error.bind(console);
  console.warn = (...values: unknown[]) => {
    diagnostics.record("warn", "console", values.map(String).join(" "));
    originalWarn(...values);
  };
  console.error = (...values: unknown[]) => {
    diagnostics.record("error", "console", values.map(String).join(" "));
    originalError(...values);
  };
  const errorUtils = (
    globalThis as typeof globalThis & {
      ErrorUtils?: {
        getGlobalHandler?: () => (error: Error, fatal?: boolean) => void;
        setGlobalHandler?: (handler: (error: Error, fatal?: boolean) => void) => void;
      };
    }
  ).ErrorUtils;
  const previous = errorUtils?.getGlobalHandler?.();
  errorUtils?.setGlobalHandler?.((error, fatal) => {
    diagnostics.capture(error, "unhandled-js", Boolean(fatal));
    previous?.(error, fatal);
  });
  const eventTarget = globalThis as typeof globalThis & {
    addEventListener?: (name: string, handler: (event: { reason?: unknown }) => void) => void;
  };
  eventTarget.addEventListener?.("unhandledrejection", (event) =>
    diagnostics.capture(event.reason, "unhandled-promise"),
  );
  diagnostics.record("info", "lifecycle", "Application diagnostics started", { ...releaseInfo(), sessionId });
}

class DiagnosticUploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "DiagnosticUploadError";
  }
}

async function uploadReportWithToken(report: QueuedReport, sessionToken: string): Promise<string> {
  const response = await fetch(`${apiBaseUrl()}/v1/diagnostics/logs`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({
      clientReportId: report.clientReportId,
      kind: report.kind,
      reason: report.reason,
      fingerprint: report.fingerprint,
      platform: Platform.OS,
      appVersion: `${Constants.expoConfig?.version ?? "unknown"} (${Constants.nativeBuildVersion ?? "dev"})`,
      occurredAt: report.occurredAt,
      entries: report.entries,
      installationId: await installationId(),
      sessionId,
      device: {
        osName: Device.osName,
        osVersion: Device.osVersion,
        modelName: Device.modelName,
        manufacturer: Device.manufacturer,
        appState: AppState.currentState,
        ...releaseInfo(),
      },
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { data?: { id?: string }; error?: { message?: string } };
  if (!response.ok || !body.data?.id)
    throw new DiagnosticUploadError(
      body.error?.message ?? `Diagnostic upload failed (${response.status}).`,
      response.status,
    );
  return body.data.id;
}

export function configureDiagnosticAuth(sessionTokens: string[], allowCloud = true): void {
  cloudDiagnosticsEnabled = allowCloud;
  currentTokens = allowCloud ? [...new Set(sessionTokens.filter(Boolean))] : [];
}

type AndroidNativeCrash = {
  clientReportId?: unknown;
  occurredAt?: unknown;
  thread?: unknown;
  exception?: unknown;
  message?: unknown;
  stack?: unknown;
};

export async function importAndroidNativeCrash(): Promise<boolean> {
  if (Platform.OS !== "android" || !cloudDiagnosticsEnabled) return false;
  if (nativeCrashImportPromise) return nativeCrashImportPromise;
  nativeCrashImportPromise = (async () => {
    // expo-file-system intentionally has no web implementation for these
    // durable native-file APIs. Loading it lazily keeps SSR/web bundles from
    // evaluating the native module while preserving Android crash recovery.
    const { File, Paths } = await import("expo-file-system");
    const marker = new File(Paths.document, "kopia-native-crash.json");
    if (!marker.exists) return false;
    let parsed: AndroidNativeCrash;
    try {
      parsed = JSON.parse(await marker.text()) as AndroidNativeCrash;
    } catch {
      marker.delete();
      return false;
    }
    const now = Date.now();
    const occurredAt =
      typeof parsed.occurredAt === "number" && Number.isFinite(parsed.occurredAt) ? parsed.occurredAt : now;
    if (occurredAt < now - RETENTION_MS) {
      marker.delete();
      return false;
    }
    const details = redactDiagnosticMeta({
      thread: parsed.thread,
      exception: parsed.exception,
      message: parsed.message,
      stack: parsed.stack,
      fatal: true,
    }) as Record<string, unknown>;
    const clientReportId =
      typeof parsed.clientReportId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(parsed.clientReportId)
        ? parsed.clientReportId
        : Crypto.randomUUID();
    await hydrate();
    await enqueueReport({
      clientReportId,
      kind: "crash",
      reason: "android-native-crash",
      fingerprint: `android-native:${String(parsed.exception ?? "Error")}:${String(parsed.message ?? "")}`.slice(
        0,
        1_000,
      ),
      occurredAt,
      expiresAt: occurredAt + RETENTION_MS,
      attempts: 0,
      entries: [
        ...uploadableSnapshot(),
        {
          at: occurredAt,
          level: "error",
          category: "android-native-crash",
          message: redactDiagnosticText(String(parsed.message || parsed.exception || "Android native crash")),
          meta: details,
        },
      ],
    });
    marker.delete();
    diagnostics.record("info", "diagnostics", "Recovered Android native crash report", {
      clientReportId: clientReportId.slice(0, 8),
    });
    return true;
  })().finally(() => {
    nativeCrashImportPromise = null;
  });
  return nativeCrashImportPromise;
}

export async function flushDiagnosticReports(sessionTokens = currentTokens): Promise<Map<string, string>> {
  const candidates = [...new Set(sessionTokens.filter(Boolean))];
  if (candidates.length === 0) return new Map();
  if (flushPromise) return flushPromise;
  flushPromise = (async () => {
    await hydrate();
    const reports = await queuedReports();
    const uploaded = new Map<string, string>();
    const remaining: QueuedReport[] = [];
    let stoppedAt = -1;
    for (const [reportIndex, report] of reports.entries()) {
      let result: string | null = null;
      let lastError: unknown;
      for (const [index, token] of candidates.entries()) {
        try {
          result = await uploadReportWithToken(report, token);
          break;
        } catch (error) {
          lastError = error;
          if (!(error instanceof DiagnosticUploadError && error.status === 401 && index < candidates.length - 1)) break;
        }
      }
      if (result) uploaded.set(report.clientReportId, result);
      else {
        remaining.push({ ...report, attempts: report.attempts + 1 });
        stoppedAt = reportIndex;
        diagnostics.record("warn", "diagnostics", "Queued report upload deferred", {
          clientReportId: report.clientReportId.slice(0, 8),
          status: lastError instanceof DiagnosticUploadError ? lastError.status : undefined,
          attempt: report.attempts + 1,
        });
        break;
      }
    }
    if (stoppedAt >= 0) remaining.push(...reports.slice(stoppedAt + 1));
    await saveReports(remaining);
    return uploaded;
  })().finally(() => {
    flushPromise = null;
  });
  return flushPromise;
}

export async function uploadShakeDiagnostics(sessionTokens: string[]): Promise<string> {
  if (!cloudDiagnosticsEnabled) throw new Error("Diagnostics are unavailable right now.");
  if (sessionTokens.filter(Boolean).length === 0) throw new Error("Sign in before sharing diagnostics.");
  await hydrate();
  const now = Date.now();
  const report: QueuedReport = {
    clientReportId: Crypto.randomUUID(),
    kind: "shake",
    reason: "manual-shake",
    occurredAt: now,
    expiresAt: now + RETENTION_MS,
    attempts: 0,
    entries: uploadableSnapshot(),
  };
  await enqueueReport(report);
  const uploaded = await flushDiagnosticReports(sessionTokens);
  const id = uploaded.get(report.clientReportId);
  if (!id)
    throw new Error("The report was saved securely on this device and will retry when the connection is available.");
  diagnostics.record("info", "diagnostics", "Diagnostic report uploaded", { reportId: id.slice(0, 8) });
  return id;
}
