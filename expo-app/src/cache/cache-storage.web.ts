export const cacheStorage = {
  async getAllKeys() {
    return typeof window === "undefined" ? [] : Object.keys(window.localStorage);
  },
  async getItem(key: string) {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  },
  async setItem(key: string, value: string) {
    window.localStorage.setItem(key, value);
  },
  async removeItem(key: string) {
    window.localStorage.removeItem(key);
  },
};
