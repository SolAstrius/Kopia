export type AvailabilityState = { unavailable: boolean; since: number; retryAt: number };
const healthy: AvailabilityState = { unavailable: false, since: 0, retryAt: 0 };
export function isCampusNetUnavailable(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && String(error.code) === "CAMPUSNET_UNAVAILABLE"
  );
}

export class CampusNetAvailability {
  private state = healthy;
  private listeners = new Set<() => void>();
  private sequence = 0;
  private lastSuccess = 0;
  private lastFailure = 0;
  private consecutiveOutages = 0;
  private lastOutageAt = 0;
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(value: AvailabilityState) {
    this.state = value;
    this.listeners.forEach((listener) => listener());
  }
  begin(probe = false): number | null {
    if (!probe && this.state.unavailable && Date.now() < this.state.retryAt) return null;
    return ++this.sequence;
  }
  success(request: number) {
    if (request < this.lastFailure) return;
    this.lastSuccess = Math.max(this.lastSuccess, request);
    this.consecutiveOutages = 0;
    this.lastOutageAt = 0;
    if (this.state.unavailable) this.publish(healthy);
  }
  failure(request: number, error: unknown) {
    if (request < this.lastSuccess || !isCampusNetUnavailable(error)) return;
    this.lastFailure = Math.max(this.lastFailure, request);
    const now = Date.now();
    this.consecutiveOutages = now - this.lastOutageAt <= 90_000 ? this.consecutiveOutages + 1 : 1;
    this.lastOutageAt = now;
    if (this.consecutiveOutages < 2) return;
    this.publish({ unavailable: true, since: this.state.since || now, retryAt: now + 60_000 });
  }
}
export const campusNetAvailability = new CampusNetAvailability();
