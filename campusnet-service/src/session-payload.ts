import type { SerializedCookieJar } from "tough-cookie";

/** A CampusNet browser session: its cookie jar and the portal page it started from. */
export type SessionPayload = {
  cookieJar: SerializedCookieJar;
  rootUrl: string;
  issuedAt: number;
  username?: string;
};
