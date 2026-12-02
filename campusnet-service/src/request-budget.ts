import { isIP } from "node:net";
import { CampusNetError } from "./errors.js";

const WINDOW_MS = 60_000;
const MAX_BUCKETS = 10_000;

export class RequestRateError extends CampusNetError {
  constructor(readonly retryAfterSeconds: number) {
    super("Too many requests. Please try again shortly.", 429, "RATE_LIMITED");
  }
}

export class RequestBudget {
  private readonly buckets = new Map<string, { count: number; endsAt: number }>();
  private nextCleanup = 0;

  constructor(private readonly now: () => number = Date.now) {}

  consume(key: string, limit: number): void {
    const now = this.now();
    if (now >= this.nextCleanup) {
      this.nextCleanup = now + WINDOW_MS;
      for (const [key, bucket] of this.buckets) if (bucket.endsAt <= now) this.buckets.delete(key);
    }
    const bucket = this.buckets.get(key);
    if (bucket && bucket.endsAt > now) {
      if (bucket.count >= limit) throw new RequestRateError(Math.ceil((bucket.endsAt - now) / 1_000));
      bucket.count++;
      return;
    }
    if (!bucket && this.buckets.size >= MAX_BUCKETS)
      throw new RequestRateError(Math.ceil((this.nextCleanup - now) / 1_000));
    this.buckets.set(key, { count: 1, endsAt: now + WINDOW_MS });
  }
}

export function normalizeIp(value: string | undefined): string | undefined {
  const ip = value
    ?.trim()
    .toLowerCase()
    .replace(/^::ffff:/u, "");
  return ip && isIP(ip) ? ip : undefined;
}

export function requestSource(
  remoteAddress: string | undefined,
  forwardedFor: string | undefined,
  trustedProxies: ReadonlySet<string>,
): { key: string; shared: boolean } {
  const peer = normalizeIp(remoteAddress);
  if (peer && trustedProxies.has(peer)) {
    const client = normalizeIp(forwardedFor?.split(",").at(-1));
    if (client) return { key: client, shared: false };
  }
  // An unconfigured local proxy, NAT or in-process request shares one larger budget.
  const shared = !peer || /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|::1$|f[cd])/u.test(peer);
  return { key: peer ?? "unknown", shared };
}
