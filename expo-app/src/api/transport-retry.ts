/**
 * Transport-level retry policy for reaching the KOPIA API.
 *
 * Campus Wi-Fi intermittently fails to resolve the API host: Android raises
 * `java.net.UnknownHostException` before any TCP or TLS connection exists, and
 * the Cloudflare edge occasionally refuses a connection outright. These faults
 * clear within seconds, but a single attempt surfaces them to the user as a
 * hard failure.
 *
 * Only requests that are safe to repeat are retried. A payment check-in must
 * never be replayed automatically: repeating it risks a second terminal
 * operation, so the decision to retry is made by the caller, per request.
 */

/** Messages seen in field diagnostics for faults that clear on their own. */
const TRANSIENT_PATTERNS = [
  /unknownhostexception/iu,
  /unable to resolve host/iu,
  /no address associated with hostname/iu,
  /nodename nor servname provided/iu,
  /connectexception/iu,
  /failed to connect to/iu,
  /connection (?:refused|reset|lost)/iu,
  /network (?:connection was lost|is unreachable|error)/iu,
  /the internet connection appears to be offline/iu,
  /software caused connection abort/iu,
  /sockettimeoutexception/iu,
  /timeout/iu,
] as const;

/**
 * Messages that look like failures but mean the caller (or the user) stopped
 * the request. Repeating these would fight the user's own cancellation.
 */
const CANCELLED_PATTERNS = [
  /fetchrequestcanceledexception/iu,
  /fetch request has been canceled/iu,
  /\baborted\b/iu,
  /^cancelled$/iu,
] as const;

export function isCancellation(cause: unknown): boolean {
  if (
    typeof cause === "object" &&
    cause !== null &&
    "name" in cause &&
    (cause as { name?: unknown }).name === "AbortError"
  )
    return true;
  const message = cause instanceof Error ? cause.message : String(cause ?? "");
  return CANCELLED_PATTERNS.some((pattern) => pattern.test(message));
}

/** True when the failure is a transport fault worth a bounded retry. */
export function isTransientTransportFailure(cause: unknown): boolean {
  if (isCancellation(cause)) return false;
  const message = cause instanceof Error ? cause.message : String(cause ?? "");
  return TRANSIENT_PATTERNS.some((pattern) => pattern.test(message));
}

/** True when the host could not be resolved, which needs its own wording. */
export function isNameResolutionFailure(cause: unknown): boolean {
  if (isCancellation(cause)) return false;
  const message = cause instanceof Error ? cause.message : String(cause ?? "");
  return /unknownhostexception|unable to resolve host|no address associated with hostname|nodename nor servname provided/iu.test(
    message,
  );
}

export type RetryOptions = {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  onRetry?: (info: { attempt: number; delayMs: number; cause: unknown }) => void;
  /** Injected in tests so the backoff does not consume real time. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
};

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The operation was aborted.", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Run `operation`, retrying only transient transport faults. Delays grow
 * exponentially with jitter so a campus-wide DNS blip does not produce a
 * synchronised retry burst from every device at once.
 */
export async function withTransportRetries<T>(operation: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    attempts = 3,
    baseDelayMs = 400,
    maxDelayMs = 4_000,
    signal,
    onRetry,
    sleep = defaultSleep,
    random = Math.random,
  } = options;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (cause) {
      const lastAttempt = attempt >= attempts;
      if (signal?.aborted || lastAttempt || !isTransientTransportFailure(cause)) throw cause;
      // Full jitter: spread retries across the whole window rather than
      // clustering every client on the same boundary.
      const ceiling = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
      const delayMs = Math.round(ceiling * (0.5 + random() * 0.5));
      onRetry?.({ attempt, delayMs, cause });
      await sleep(delayMs, signal);
    }
  }
}
