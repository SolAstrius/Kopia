import * as SecureStore from "expo-secure-store";
import { isSecandaSession, type SecandaSession } from "./types";

const KEY = "campusplus.secanda.session.v1";
// CampusNet username that linked this SECANDA session on the device.
const OWNER_KEY = "campusplus.secanda.owner.v1";

export async function loadSecandaSession(): Promise<SecandaSession | null> {
  const value = await SecureStore.getItemAsync(KEY);
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (isSecandaSession(parsed)) return parsed;
    throw new Error("Invalid SECANDA session.");
  } catch {
    await SecureStore.deleteItemAsync(KEY);
    return null;
  }
}

export async function saveSecandaSession(session: SecandaSession): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(session), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function clearSecandaSession(): Promise<void> {
  await Promise.all([SecureStore.deleteItemAsync(KEY), SecureStore.deleteItemAsync(OWNER_KEY)]);
}

export async function loadSecandaOwner(): Promise<string | null> {
  return SecureStore.getItemAsync(OWNER_KEY);
}

export async function saveSecandaOwner(username: string): Promise<void> {
  await SecureStore.setItemAsync(OWNER_KEY, username, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}
