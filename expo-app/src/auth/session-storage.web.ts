const SESSION_KEY = "campusnet.session.v1";
const GUEST_MODE_KEY = "campusnet.guest-mode.v1";
const USER_KEY = "campusnet.user.v1";
const PRIVATE_CREDENTIALS_KEY = "campusnet.private-credentials.v1";
const ACCOUNT_MODE_KEY = "campusnet.account-mode.v1";
const CONFESSIONS_SESSION_KEY = "confessions.session.v1";

export const sessionStorage = {
  async read() {
    return typeof window === "undefined" ? null : window.sessionStorage.getItem(SESSION_KEY);
  },
  async write(value: string) {
    window.sessionStorage.setItem(SESSION_KEY, value);
  },
  async clear() {
    window.sessionStorage.removeItem(SESSION_KEY);
  },
  async readUser() {
    return typeof window === "undefined" ? null : window.localStorage.getItem(USER_KEY);
  },
  async writeUser(value: string) {
    window.localStorage.setItem(USER_KEY, value);
  },
  async clearUser() {
    window.localStorage.removeItem(USER_KEY);
  },
  async clearRetiredAccountData() {
    await Promise.allSettled([
      Promise.resolve().then(() => window.sessionStorage.removeItem(PRIVATE_CREDENTIALS_KEY)),
      Promise.resolve().then(() => window.localStorage.removeItem(ACCOUNT_MODE_KEY)),
    ]);
  },
  async readConfessionPublication(account: string) {
    return window.localStorage.getItem(`confessions.publication.v1.${account}`);
  },
  async writeConfessionPublication(account: string, value: string) {
    window.localStorage.setItem(`confessions.publication.v1.${account}`, value);
  },
  async readConfessionsSession() {
    return typeof window === "undefined" ? null : window.localStorage.getItem(CONFESSIONS_SESSION_KEY);
  },
  async writeConfessionsSession(value: string) {
    window.localStorage.setItem(CONFESSIONS_SESSION_KEY, value);
  },
  async clearConfessionsSession() {
    window.localStorage.removeItem(CONFESSIONS_SESSION_KEY);
  },
  async readGuestMode() {
    return typeof window !== "undefined" && window.localStorage.getItem(GUEST_MODE_KEY) === "true";
  },
  async writeGuestMode(enabled: boolean) {
    if (enabled) window.localStorage.setItem(GUEST_MODE_KEY, "true");
    else window.localStorage.removeItem(GUEST_MODE_KEY);
  },
};
