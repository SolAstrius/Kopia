import { createHash } from "node:crypto";
import { auditedFetch } from "./audit.js";
import type { TeamsTokens } from "./app-store.js";
import { CampusNetError, CampusNetUnavailableError, SessionExpiredError } from "./errors.js";
import type { Homework } from "./models.js";

const GRAPH_ROOT = "https://graph.microsoft.com/v1.0";
const GRAPH_HOST = new URL(GRAPH_ROOT).hostname;
const SCOPES = ["openid", "profile", "offline_access", "EduAssignments.ReadBasic"];

type TokenResponse = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
type GraphAssignment = {
  id?: unknown;
  classId?: unknown;
  displayName?: unknown;
  dueDateTime?: unknown;
  closeDateTime?: unknown;
  status?: unknown;
  allowLateSubmissions?: unknown;
  webUrl?: unknown;
};
type GraphPage = { value?: unknown; "@odata.nextLink"?: unknown };

export type TeamsAuthorization = { authorizationUrl: string };

function environment(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

function tenant(): string {
  const value = environment("TEAMS_TENANT_ID") ?? "organizations";
  if (!/^(?:organizations|common|consumers|[0-9a-f-]{36}|[a-z0-9.-]+)$/iu.test(value)) {
    throw new Error("TEAMS_TENANT_ID must be an Entra tenant ID or domain.");
  }
  return value;
}

function configuration(): { clientId: string; clientSecret?: string; redirectUri: string; tenant: string } {
  const clientId = environment("TEAMS_CLIENT_ID");
  if (!clientId) throw new CampusNetError("Teams is not configured on this server.", 503, "TEAMS_NOT_CONFIGURED");
  const redirectUri = environment("TEAMS_REDIRECT_URI") ?? "constructors://teams";
  // Microsoft validates this exact URI. Accept only a deep link or HTTPS URL,
  // never a filesystem/data URL accidentally supplied by a deployment variable.
  const parsed = new URL(redirectUri);
  if (parsed.protocol !== "https:" && parsed.protocol !== "constructors:") {
    throw new Error("TEAMS_REDIRECT_URI must be an HTTPS URL or constructors:// deep link.");
  }
  return { clientId, clientSecret: environment("TEAMS_CLIENT_SECRET"), redirectUri, tenant: tenant() };
}

function tokenUrl(config: ReturnType<typeof configuration>): string {
  return `https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/token`;
}

function base64UrlHash(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

function parseTokens(payload: TokenResponse, oldRefreshToken?: string): TeamsTokens {
  if (typeof payload.access_token !== "string" || !payload.access_token || typeof payload.expires_in !== "number") {
    throw new CampusNetError("Microsoft did not return a usable Teams token.", 502, "TEAMS_TOKEN_INVALID");
  }
  const refreshToken =
    typeof payload.refresh_token === "string" && payload.refresh_token ? payload.refresh_token : oldRefreshToken;
  if (!refreshToken) throw new SessionExpiredError("Teams needs to be connected again.");
  return {
    accessToken: payload.access_token,
    refreshToken,
    expiresAt: Date.now() + Math.max(60, payload.expires_in) * 1_000,
  };
}

async function exchange(fields: URLSearchParams, oldRefreshToken?: string): Promise<TeamsTokens> {
  const config = configuration();
  fields.set("client_id", config.clientId);
  if (config.clientSecret) fields.set("client_secret", config.clientSecret);
  let response: Response;
  try {
    // Never audit token endpoint bodies: they contain the refresh token itself.
    response = await globalThis.fetch(tokenUrl(config), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: fields,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new CampusNetUnavailableError();
  }
  if (!response.ok) {
    if (response.status === 400 || response.status === 401)
      throw new SessionExpiredError("Teams authorization expired. Connect Teams again.");
    throw new CampusNetUnavailableError();
  }
  return parseTokens((await response.json()) as TokenResponse, oldRefreshToken);
}

export function teamsConfigured(): boolean {
  return Boolean(environment("TEAMS_CLIENT_ID"));
}

export function beginTeamsAuthorization(state: string, codeVerifier: string): TeamsAuthorization {
  const config = configuration();
  if (!/^[A-Za-z0-9_-]{43,128}$/u.test(codeVerifier)) throw new Error("Invalid Teams PKCE verifier.");
  const url = new URL(`https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/authorize`);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", base64UrlHash(codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  return { authorizationUrl: url.toString() };
}

export async function completeTeamsAuthorization(code: string, codeVerifier: string): Promise<TeamsTokens> {
  const config = configuration();
  return exchange(
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: config.redirectUri,
      code_verifier: codeVerifier,
    }),
  );
}

export async function refreshTeamsTokens(tokens: TeamsTokens): Promise<TeamsTokens> {
  return exchange(
    new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refreshToken }),
    tokens.refreshToken,
  );
}

function graphUrl(value: string): string {
  const url = new URL(value, GRAPH_ROOT);
  if (url.protocol !== "https:" || url.hostname !== GRAPH_HOST || !url.pathname.startsWith("/v1.0/education/")) {
    throw new CampusNetError("Microsoft Graph returned an unexpected pagination link.", 502, "TEAMS_GRAPH_CHANGED");
  }
  return url.toString();
}

function homeworkFromGraph(value: GraphAssignment): Homework | null {
  if (
    typeof value.id !== "string" ||
    typeof value.classId !== "string" ||
    typeof value.displayName !== "string" ||
    typeof value.dueDateTime !== "string" ||
    Number.isNaN(Date.parse(value.dueDateTime))
  )
    return null;
  const closeAt =
    typeof value.closeDateTime === "string" && !Number.isNaN(Date.parse(value.closeDateTime))
      ? new Date(value.closeDateTime).toISOString()
      : undefined;
  return {
    id: `teams:${value.classId}:${value.id}`,
    source: "teams",
    title: value.displayName,
    course: value.classId,
    dueAt: new Date(value.dueDateTime).toISOString(),
    closeAt,
    status: typeof value.status === "string" ? value.status : undefined,
    allowLateSubmissions: typeof value.allowLateSubmissions === "boolean" ? value.allowLateSubmissions : undefined,
    kind: "assignment",
    webUrl: typeof value.webUrl === "string" && value.webUrl.startsWith("https://") ? value.webUrl : undefined,
  };
}

async function graphAssignments(accessToken: string): Promise<Homework[]> {
  const first = new URL(`${GRAPH_ROOT}/education/me/assignments`);
  first.searchParams.set(
    "$select",
    "id,classId,displayName,dueDateTime,closeDateTime,status,allowLateSubmissions,webUrl",
  );
  first.searchParams.set("$orderby", "dueDateTime");
  first.searchParams.set("$top", "100");
  const homework: Homework[] = [];
  let url: string | undefined = first.toString();
  for (let pages = 0; url && pages < 10; pages += 1) {
    let response: Response;
    try {
      response = await auditedFetch(globalThis.fetch, "teams", "GET assignments", graphUrl(url), {
        headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new CampusNetUnavailableError();
    }
    if (response.status === 401) throw new SessionExpiredError("Teams access token expired.");
    if (response.status === 403)
      throw new CampusNetError(
        "Teams did not grant EduAssignments.ReadBasic. Ask the university administrator to approve this permission.",
        403,
        "TEAMS_PERMISSION_DENIED",
      );
    if (response.status >= 500 || response.status === 429) throw new CampusNetUnavailableError();
    if (!response.ok)
      throw new CampusNetError("Microsoft Graph could not load Teams assignments.", 502, "TEAMS_GRAPH_ERROR");
    const body = (await response.json()) as GraphPage;
    if (Array.isArray(body.value)) {
      homework.push(...body.value.flatMap((item) => homeworkFromGraph(item as GraphAssignment) ?? []));
    }
    url = typeof body["@odata.nextLink"] === "string" ? body["@odata.nextLink"] : undefined;
  }
  if (url) throw new CampusNetError("Microsoft Graph returned too many assignment pages.", 502, "TEAMS_GRAPH_CHANGED");
  return homework.sort((left, right) => left.dueAt.localeCompare(right.dueAt));
}

/** Refreshes exactly once after an unexpectedly rejected Graph token. */
export async function teamsHomework(tokens: TeamsTokens): Promise<{ homework: Homework[]; tokens: TeamsTokens }> {
  let active = tokens;
  if (active.expiresAt <= Date.now() + 60_000) active = await refreshTeamsTokens(active);
  try {
    return { homework: await graphAssignments(active.accessToken), tokens: active };
  } catch (error) {
    if (!(error instanceof SessionExpiredError)) throw error;
    active = await refreshTeamsTokens(active);
    return { homework: await graphAssignments(active.accessToken), tokens: active };
  }
}
