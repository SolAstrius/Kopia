type Permission = { granted: boolean; status: string; canAskAgain: boolean };
type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
type PermissionApi = { get(): Promise<Permission>; request(): Promise<Permission> };
// Device-wide, deliberately independent of the signed-in account and logout cleanup.
const PROMPTED_KEY = "kopia.notifications.prompted.v1";

export class NotificationPermissionOnce {
  private pending: Promise<unknown> = Promise.resolve();
  private readonly storage: Storage;
  constructor(storage: Storage) {
    this.storage = storage;
  }

  allowed(api: PermissionApi, isCurrent: () => boolean): Promise<boolean> {
    const result = this.pending
      .catch(() => undefined)
      .then(async () => {
        if (!isCurrent()) return false;
        const permission = await api.get();
        if (!isCurrent()) return false;
        if (permission.granted) return true;
        if (permission.status !== "undetermined" || !permission.canAskAgain) return false;
        if (await this.storage.getItem(PROMPTED_KEY)) return false;
        if (!isCurrent()) return false;
        // Record BEFORE invoking iOS: foreground events, relaunches and failures
        // must never turn one invitation into repeated permission requests.
        await this.storage.setItem(PROMPTED_KEY, "1");
        if (!isCurrent()) return false;
        return (await api.request()).granted;
      });
    this.pending = result;
    return result;
  }
}
