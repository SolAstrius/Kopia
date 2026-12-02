// getDevicePushTokenAsync itself emits a token event on iOS. Cache that token
// before notifying listeners so the ensuing sync never requests it in a loop.
export class PushTokenCache {
  private value: string | null = null;
  private pending: Promise<string | null> | null = null;
  private revision = 0;

  observe(token: string): boolean {
    if (this.value === token) return false;
    this.value = token;
    this.revision += 1;
    return true;
  }

  get(read: () => Promise<string | null>): Promise<string | null> {
    if (this.value) return Promise.resolve(this.value);
    if (this.pending) return this.pending;
    const revision = this.revision;
    this.pending = read()
      .then((token) => {
        if (token && this.revision === revision) this.observe(token);
        return this.value;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }
}
