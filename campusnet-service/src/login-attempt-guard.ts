import { LoginThrottledError } from "./errors.js";

type AttemptState = {
  blockedUntil: number;
  failures: number;
  inFlight: boolean;
  lastFailureAt: number;
};

const FAILURE_WINDOW_MS = 30 * 60 * 1_000;
const MAX_TRACKED_USERNAMES = 10_000;
const COOLDOWNS_MS = [5 * 60 * 1_000, 15 * 60 * 1_000, 30 * 60 * 1_000] as const;

export class LoginAttemptGuard {
  private readonly attempts = new Map<string, AttemptState>();
  private nextCleanup = 0;

  constructor(private readonly now: () => number = Date.now) {}

  begin(username: string): void {
    const key = normalizeUsername(username);
    const timestamp = this.now();
    if (timestamp >= this.nextCleanup) {
      this.nextCleanup = timestamp + 60_000;
      for (const [name, attempt] of this.attempts) {
        if (!attempt.inFlight && timestamp - attempt.lastFailureAt > FAILURE_WINDOW_MS) this.attempts.delete(name);
      }
    }
    const previous = this.attempts.get(key);
    if (previous?.inFlight) throw new LoginThrottledError(15);
    if (!previous && this.attempts.size >= MAX_TRACKED_USERNAMES) throw new LoginThrottledError(60);
    const state =
      previous && timestamp - previous.lastFailureAt <= FAILURE_WINDOW_MS
        ? previous
        : { blockedUntil: 0, failures: 0, inFlight: false, lastFailureAt: 0 };

    if (state.blockedUntil > timestamp) {
      throw new LoginThrottledError(Math.max(1, Math.ceil((state.blockedUntil - timestamp) / 1_000)));
    }

    state.inFlight = true;
    this.attempts.set(key, state);
  }

  recordFailure(username: string): void {
    const key = normalizeUsername(username);
    const timestamp = this.now();
    const state = this.attempts.get(key) ?? {
      blockedUntil: 0,
      failures: 0,
      inFlight: false,
      lastFailureAt: 0,
    };
    state.failures += 1;
    state.inFlight = false;
    state.lastFailureAt = timestamp;
    state.blockedUntil = timestamp + COOLDOWNS_MS[Math.min(state.failures - 1, COOLDOWNS_MS.length - 1)]!;
    this.attempts.set(key, state);
  }

  finish(username: string): void {
    const key = normalizeUsername(username);
    const state = this.attempts.get(key);
    if (!state?.failures) this.attempts.delete(key);
    else state.inFlight = false;
  }

  clear(username: string): void {
    this.attempts.delete(normalizeUsername(username));
  }
}

function normalizeUsername(username: string): string {
  return username.trim().toLocaleLowerCase("en");
}
