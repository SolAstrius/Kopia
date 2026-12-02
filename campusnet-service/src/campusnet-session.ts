import { CampusNetClient } from "./campusnet-client.js";
import { SessionExpiredError } from "./errors.js";
import type { StoredSession } from "./app-store.js";
import type { CampusNetUser } from "./models.js";
import type { SessionPayload } from "./session-payload.js";

type ResumedCampusNetClient = {
  sessionPayload(): SessionPayload;
  user(): CampusNetUser;
};

type CampusNetAuthentication<T extends ResumedCampusNetClient> = {
  resume(payload: SessionPayload): Promise<T>;
  login(username: string, password: string): Promise<T>;
};

type CampusNetSessionWriter = {
  updateCampusNet(token: string, payload: SessionPayload, displayName?: string): void;
};

/**
 * Resume the stored CampusNet cookie jar and perform exactly one server-side
 * re-login when CampusNet reports cookie expiry or the stored navigation URL
 * cannot be replayed (legacy sessions saved with a bare results POST action).
 * Transport/parser failures are deliberately not retried as credential
 * submissions, preventing a broken upstream page from locking the account.
 */
export async function resumeOrReloginCampusNet<T extends ResumedCampusNetClient = CampusNetClient>(
  session: StoredSession,
  writer: CampusNetSessionWriter,
  authentication?: CampusNetAuthentication<T>,
): Promise<T> {
  const authenticator = authentication ?? (CampusNetClient as unknown as CampusNetAuthentication<T>);
  try {
    return await authenticator.resume(session.campusNet);
  } catch (error) {
    if (!(error instanceof SessionExpiredError) || !session.credentials) throw error;
    const client = await authenticator.login(session.credentials.username, session.credentials.password);
    writer.updateCampusNet(session.token, client.sessionPayload(), client.user().displayName);
    return client;
  }
}
