import { isSecandaSession, type SecandaSession } from "./types";

const KEY = "campusplus.secanda.session.v1";
// CampusNet username that linked this SECANDA session on the device.
const OWNER_KEY = "campusplus.secanda.owner.v1";

export async function loadSecandaSession(): Promise<SecandaSession | null> {
  const value = globalThis.sessionStorage?.getItem(KEY);
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (isSecandaSession(parsed)) return parsed;
    throw new Error("Invalid SECANDA session.");
  } catch {
    globalThis.sessionStorage?.removeItem(KEY);
    return null;
  }
}

export async function saveSecandaSession(session: SecandaSession): Promise<void> {
  globalThis.sessionStorage?.setItem(KEY, JSON.stringify(session));
}

export async function clearSecandaSession(): Promise<void> {
  globalThis.sessionStorage?.removeItem(KEY);
  globalThis.sessionStorage?.removeItem(OWNER_KEY);
}

export async function loadSecandaOwner(): Promise<string | null> {
  return globalThis.sessionStorage?.getItem(OWNER_KEY) ?? null;
}

export async function saveSecandaOwner(username: string): Promise<void> {
  globalThis.sessionStorage?.setItem(OWNER_KEY, username);
}
