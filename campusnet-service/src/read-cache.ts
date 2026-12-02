/**
 * Short-lived cache with single-flight deduplication for expensive upstream
 * reads.
 *
 * A single CampusNet-backed route such as `GET /v1/results` fans out to a dozen
 * upstream requests and takes roughly twenty seconds. Clients in the field poll
 * these routes on a fixed timer, so without this layer one device alone can
 * sustain hundreds of CampusNet requests an hour and push the university portal
 * into returning HTTP 503.
 *
 * Entries are per subject: the key must already identify the account, so one
 * user can never observe another user's cached data.
 */
/**
 * Separator between a cache key's parts. A unit separator cannot occur in a
 * hashed subject key, a route name or a query argument, so no combination of
 * parts from one account can ever collide with another account's key.
 */
const CACHE_KEY_SEPARATOR = "\u001f";

export class ReadCache {
  private readonly entries = new Map<string, { expiresAt: number; value: unknown }>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Resolve `key`, reusing a fresh cached value or joining an identical request
   * that is already running. A rejected read is never cached, and its failure
   * is shared only with the callers already waiting on it.
   */
  async read<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.entries.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value as T;
    if (cached) this.entries.delete(key);

    const running = this.inFlight.get(key);
    if (running) return running as Promise<T>;

    const pending = (async () => {
      const value = await load();
      this.entries.set(key, { expiresAt: this.now() + this.ttlMs, value });
      this.evictExpired();
      return value;
    })();
    this.inFlight.set(key, pending);
    try {
      return await pending;
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** Drop every entry for a subject, e.g. after a write or on sign-out. */
  invalidateSubject(subjectKey: string): void {
    for (const key of this.entries.keys()) {
      if (key.startsWith(`${subjectKey}${CACHE_KEY_SEPARATOR}`)) this.entries.delete(key);
    }
  }

  /** Test and diagnostic helper: number of live cached entries. */
  size(): number {
    return this.entries.size;
  }

  private evictExpired(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
    // Bound memory even when every entry is still fresh. Map preserves
    // insertion order, so the oldest inserted keys go first.
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }
}

export const cacheKey = (subjectKey: string, ...parts: Array<string | undefined>): string =>
  [subjectKey, ...parts.map((part) => part ?? "")].join(CACHE_KEY_SEPARATOR);
