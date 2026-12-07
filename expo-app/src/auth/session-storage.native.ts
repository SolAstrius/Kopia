import * as SecureStore from "expo-secure-store";

const SESSION_KEY = "campusnet.session.v1";
const GUEST_MODE_KEY = "campusnet.guest-mode.v1";
const USER_KEY = "campusnet.user.v1";
const PRIVATE_CREDENTIALS_KEY = "campusnet.private-credentials.v1";
const ACCOUNT_MODE_KEY = "campusnet.account-mode.v1";
const CONFESSIONS_SESSION_KEY = "confessions.session.v1";
const KEYCHAIN_OPTIONS = {
  // CampusNet rotates its encrypted session after every read. This accessibility
  // class still keeps the token device-only while permitting background writes
  // after the owner has unlocked the phone once since boot.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
} as const;

export const sessionStorage = {
  read: () => SecureStore.getItemAsync(SESSION_KEY),
  write: (value: string) => SecureStore.setItemAsync(SESSION_KEY, value, KEYCHAIN_OPTIONS),
  clear: () => SecureStore.deleteItemAsync(SESSION_KEY),
  readUser: () => SecureStore.getItemAsync(USER_KEY),
  writeUser: (value: string) => SecureStore.setItemAsync(USER_KEY, value, KEYCHAIN_OPTIONS),
  clearUser: () => SecureStore.deleteItemAsync(USER_KEY),
  async clearRetiredAccountData() {
    await Promise.allSettled([
      SecureStore.deleteItemAsync(PRIVATE_CREDENTIALS_KEY),
      SecureStore.deleteItemAsync(ACCOUNT_MODE_KEY),
    ]);
  },
  readConfessionPublication: (account: string) => SecureStore.getItemAsync(`confessions.publication.v1.${account}`),
  writeConfessionPublication: (account: string, value: string) =>
    SecureStore.setItemAsync(`confessions.publication.v1.${account}`, value, KEYCHAIN_OPTIONS),
  readConfessionsSession: () => SecureStore.getItemAsync(CONFESSIONS_SESSION_KEY),
  writeConfessionsSession: (value: string) =>
    SecureStore.setItemAsync(CONFESSIONS_SESSION_KEY, value, KEYCHAIN_OPTIONS),
  clearConfessionsSession: () => SecureStore.deleteItemAsync(CONFESSIONS_SESSION_KEY),
  readGuestMode: async () => (await SecureStore.getItemAsync(GUEST_MODE_KEY)) === "true",
  writeGuestMode: (enabled: boolean) =>
    enabled
      ? SecureStore.setItemAsync(GUEST_MODE_KEY, "true", KEYCHAIN_OPTIONS)
      : SecureStore.deleteItemAsync(GUEST_MODE_KEY),
};
