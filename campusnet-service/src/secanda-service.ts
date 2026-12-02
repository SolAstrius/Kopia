import { auditedFetch } from "./audit.js";
import { CampusNetError, SecandaAuthorizationExpiredError, SessionExpiredError } from "./errors.js";

const CONFIG = {
  affiliationId: 213,
  clientId: "app.secanda.constructor",
  tokenUrl: "https://id.secanda.app/connect/token",
  userInfoUrl: "https://id.secanda.app/connect/userinfo",
  revokeUrl: "https://id.secanda.app/connect/revocation",
  platformUrl: "https://platform.secanda.app",
  paymentUrl: "https://customer.pay.api.secanda.app",
} as const;

export type SecandaUser = { id: string; fullName: string; email: string };
export type SecandaTokens = {
  accessToken: string;
  refreshToken: string;
  idToken: string;
  expiresAt: number;
  user: SecandaUser;
};
export type WalletActivity = { id: string; title: string; amount: number; date: number; category?: string };
export type WalletAccount = {
  id: string;
  remoteAccountId: number;
  affiliationName: string;
  personName?: string;
  personType?: string;
  balance: number;
  currency: string;
  status?: string;
  hidesBalance: boolean;
  activities: WalletActivity[];
};
export type CampusCard = {
  id: string;
  number: string;
  matriculationNumber?: string;
  status?: string;
  type?: string;
  affiliation: string;
  personName?: string;
  validUntil?: string;
  libraryId?: string;
};
export type WalletSnapshot = { accounts: WalletAccount[]; selectedAccountId?: string; cards?: CampusCard[] };
export type PaymentStatus =
  "created" | "processing" | "authorized" | "paid" | "expired" | "rejected" | "aborted" | "completed";
export type PaymentDetail = { amount?: number | string; currency?: string; purpose?: string; receipt?: string };
export type PaymentProgress = {
  paymentId: string;
  status: PaymentStatus;
  detail?: PaymentDetail;
  detailError?: string;
  observedAt: number;
  raw?: unknown;
};
export type LedgerExport = { contentType: string; fileName: string; body: Buffer };
export type LedgerFileType = "Csv" | "Pdf";
export type LedgerQuery = { from?: string; to?: string; fileType: LedgerFileType; languageCode?: string };
export type PaymentReceipt = {
  paymentId: string;
  reference: string;
  merchant: string;
  amount?: number;
  currency: string;
  detailAvailable: boolean;
  outcome: "paid" | "completed";
  paidAt: number;
};

type ApiError = Error & { status?: number; data?: unknown };
type UserInfo = { sub?: string; preferred_username?: string; name?: string; given_name?: string; family_name?: string };
type AccountResponse = { accountId: number; balance: number; currency: string; status?: string };
type PersonResponse = {
  personId: number;
  formattedName?: string;
  type?: string;
  accounts?: AccountResponse[];
  media?: Array<{ mediumId: number; uid?: string; externalId1?: string; status?: string; type?: string }>;
  metadata?: {
    ValidityEndDate?: string;
    ValidityStartDate?: string;
    LibraryId?: string;
    CategoryName?: string;
    PersonStatus?: string;
  };
};
type AffiliationResponse = {
  affiliationId: number;
  name?: string;
  status?: string;
  configuration?: {
    hideWalletBalance?: boolean;
    selfActivationAllowed?: boolean;
    defaultCategoryName?: string;
    isUpdatePersonAllowed?: boolean;
  };
  persons?: PersonResponse[];
};
type IdentifierResponse = { identifierId: number; affiliations?: AffiliationResponse[] };
type TransactionResponse = {
  transactionId?: string | number;
  element?: string;
  description?: string;
  amount: number;
  date?: string;
  type?: string;
  typeName?: string;
};
type SecandaProfileResponse = {
  firstName?: string;
  lastName?: string;
  gender?: string;
  birthdate?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  countryCode?: string;
  languageCode?: string;
  phoneNumber?: string;
};

export function secandaActivityTitle(row: Pick<TransactionResponse, "description" | "element" | "typeName">): string {
  const candidate = row.description?.trim() || row.element?.trim() || row.typeName?.trim();
  if (!candidate || /^terminal\s*#\s*(?:null|undefined)?$/iu.test(candidate)) return "Campus terminal";
  return candidate;
}

async function jsonRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const method = options.method?.toUpperCase() ?? "GET";
  const target = new URL(url);
  const timeoutSignal = AbortSignal.timeout(25_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  const response = await auditedFetch(
    globalThis.fetch,
    "secanda",
    `${method} ${target.hostname}${target.pathname}`,
    url,
    { ...options, signal },
  );
  const raw = await response.text();
  let data: unknown;
  try {
    data = raw ? JSON.parse(raw) : undefined;
  } catch {
    data = raw;
  }
  if (!response.ok) {
    const error = new Error(`SECANDA request failed (HTTP ${response.status}).`) as ApiError;
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data as T;
}

async function authorized<T>(url: string, accessToken: string): Promise<T> {
  return jsonRequest<T>(url, {
    headers: { accept: "application/json", "accept-language": "en-US,en", authorization: `Bearer ${accessToken}` },
  });
}

async function authorizedPost<T>(url: string, accessToken: string, body?: unknown): Promise<T> {
  return jsonRequest<T>(url, {
    method: "POST",
    headers: {
      accept: "application/json",
      "accept-language": "en-US,en",
      authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function tokenRequest(
  parameters: Record<string, string>,
): Promise<{ access_token: string; refresh_token?: string; id_token?: string; expires_in?: number }> {
  const clientSecret = process.env.SECANDA_CLIENT_SECRET ?? "";
  if (!clientSecret) throw new Error("SECANDA_CLIENT_SECRET is not configured on the server.");
  return jsonRequest(CONFIG.tokenUrl, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...parameters, client_secret: clientSecret }),
  });
}

export async function exchangeSecandaCode(
  code: string,
  codeVerifier: string,
  redirectUri: string,
  fallbackEmail: string,
): Promise<SecandaTokens> {
  if (redirectUri !== "constructors://") throw new Error("Invalid SECANDA redirect URI.");
  const token = await tokenRequest({
    grant_type: "authorization_code",
    client_id: CONFIG.clientId,
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
  const info = await authorized<UserInfo>(CONFIG.userInfoUrl, token.access_token);
  const normalizedEmail = (info.preferred_username ?? fallbackEmail).trim().toLowerCase();
  const fullName =
    info.name?.trim() ||
    [info.given_name, info.family_name].filter(Boolean).join(" ").trim() ||
    normalizedEmail.split("@")[0] ||
    "Constructor user";
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? "",
    idToken: token.id_token ?? "",
    expiresAt: Date.now() + (token.expires_in ?? 3_600) * 1_000,
    user: { id: info.sub ?? normalizedEmail, fullName, email: normalizedEmail },
  };
}

export async function refreshSecanda(tokens: SecandaTokens): Promise<SecandaTokens> {
  const remaining = tokens.expiresAt - Date.now();
  if (remaining > 5 * 60_000) return tokens;
  if (!tokens.refreshToken) {
    if (remaining > 0) return tokens;
    throw new SecandaAuthorizationExpiredError("Your SECANDA session expired. Reconnect the wallet.");
  }
  const token = await tokenRequest({
    grant_type: "refresh_token",
    client_id: CONFIG.clientId,
    refresh_token: tokens.refreshToken,
  }).catch((cause: unknown) => {
    const error = cause as ApiError;
    if (error.status === 400 && (error.data as { error?: string } | undefined)?.error === "invalid_grant") {
      throw new SecandaAuthorizationExpiredError();
    }
    throw cause;
  });
  return {
    ...tokens,
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? tokens.refreshToken,
    idToken: token.id_token ?? tokens.idToken,
    expiresAt: Date.now() + (token.expires_in ?? 3_600) * 1_000,
  };
}

async function discoverGraph(initial: IdentifierResponse[], accessToken: string): Promise<IdentifierResponse[]> {
  let candidates: AffiliationResponse[] = [];
  try {
    candidates = await authorized(`${CONFIG.platformUrl}/api/v1/Affiliations/${CONFIG.affiliationId}/all`, accessToken);
  } catch (cause) {
    if ((cause as ApiError).status === 401) throw cause;
  }
  const output: IdentifierResponse[] = [];
  for (const identifier of initial) {
    const affiliations = new Map((identifier.affiliations ?? []).map((item) => [item.affiliationId, item]));
    try {
      const linked = await authorized<AffiliationResponse[]>(
        `${CONFIG.platformUrl}/api/v1/identifiers/${identifier.identifierId}/Affiliations/expand`,
        accessToken,
      );
      linked.forEach((item) =>
        affiliations.set(item.affiliationId, { ...affiliations.get(item.affiliationId), ...item }),
      );
    } catch (cause) {
      if ((cause as ApiError).status === 401) throw cause;
    }
    for (const candidate of candidates.slice(0, 64)) {
      const existing = affiliations.get(candidate.affiliationId);
      if (existing) {
        affiliations.set(candidate.affiliationId, {
          ...candidate,
          ...existing,
          configuration: { ...candidate.configuration, ...existing.configuration },
        });
        continue;
      }
      try {
        const value = await authorized<AffiliationResponse>(
          `${CONFIG.platformUrl}/api/v1/identifiers/${identifier.identifierId}/Affiliations/${candidate.affiliationId}/expand`,
          accessToken,
        );
        affiliations.set(value.affiliationId, value);
      } catch (cause) {
        if ((cause as ApiError).status === 401) throw cause;
      }
    }
    for (const [affiliationId, affiliation] of [...affiliations]) {
      try {
        const persons = await authorized<PersonResponse[]>(
          `${CONFIG.platformUrl}/api/v1/identifiers/${identifier.identifierId}/affiliations/${affiliationId}/Persons/expand`,
          accessToken,
        );
        const enriched: PersonResponse[] = [];
        for (const person of persons) {
          const accounts = new Map((person.accounts ?? []).map((item) => [item.accountId, item]));
          try {
            const direct = await authorized<AccountResponse[]>(
              `${CONFIG.platformUrl}/api/v1/identifiers/${identifier.identifierId}/affiliations/${affiliationId}/persons/${person.personId}/Accounts`,
              accessToken,
            );
            direct.forEach((item) => accounts.set(item.accountId, item));
          } catch (cause) {
            if ((cause as ApiError).status === 401) throw cause;
          }
          enriched.push({
            ...affiliation.persons?.find((item) => item.personId === person.personId),
            ...person,
            accounts: [...accounts.values()].sort((a, b) => a.accountId - b.accountId),
          });
        }
        affiliations.set(affiliationId, { ...affiliation, persons: enriched });
      } catch (cause) {
        if ((cause as ApiError).status === 401) throw cause;
      }
    }
    output.push({ ...identifier, affiliations: [...affiliations.values()] });
  }
  return output;
}

async function activities(
  accessToken: string,
  path: { identifierId: number; affiliationId: number; personId: number; accountId: number },
  key: string,
): Promise<WalletActivity[]> {
  try {
    const rows = await authorized<TransactionResponse[]>(
      `${CONFIG.platformUrl}/api/v1/identifiers/${path.identifierId}/affiliations/${path.affiliationId}/persons/${path.personId}/accounts/${path.accountId}/Transactions?take=500`,
      accessToken,
    );
    return rows
      .map((row, index) => ({
        id: `${key}-${row.transactionId ?? index}`,
        title: secandaActivityTitle(row),
        amount: Number(row.amount),
        date: row.date ? Date.parse(row.date) || 0 : 0,
        category: row.typeName?.trim() || row.type?.trim() || undefined,
      }))
      .filter((row) => Number.isFinite(row.amount))
      .sort((a, b) => b.date - a.date);
  } catch (cause) {
    if ((cause as ApiError).status === 404) return [];
    throw cause;
  }
}

export async function secandaWallet(tokens: SecandaTokens): Promise<{ tokens: SecandaTokens; wallet: WalletSnapshot }> {
  const active = await refreshSecanda(tokens);
  let initial = await authorized<IdentifierResponse[]>(
    `${CONFIG.platformUrl}/api/v1/Identifiers/expand`,
    active.accessToken,
  );
  let identifiers = await discoverGraph(initial, active.accessToken);
  // The Owner person's formattedName (used for both this wallet's personName fields and the
  // card image) is a denormalized copy of /api/v1/profile that SECANDA can silently let drift
  // back to an older value on its own — independent of anything KOPIA does. Detect that here,
  // on every wallet fetch, and self-heal it: refresh the mismatched person and re-read the
  // graph, so a resynced name (see updateSecandaProfileName) can't quietly regress again.
  const staleOwners = identifiers.flatMap((identifier) =>
    (identifier.affiliations ?? []).flatMap((affiliation) =>
      affiliation.configuration?.isUpdatePersonAllowed
        ? (affiliation.persons ?? [])
            .filter(
              (person) =>
                person.type?.toLowerCase() === "owner" &&
                person.formattedName?.trim().toLowerCase() !== active.user.fullName.trim().toLowerCase(),
            )
            .map((person) => ({ identifier, affiliation, person }))
        : [],
    ),
  );
  if (staleOwners.length) {
    await Promise.allSettled(
      staleOwners.map(({ identifier, affiliation, person }) =>
        authorizedPost<void>(
          `${CONFIG.platformUrl}/api/v1/identifiers/${identifier.identifierId}/affiliations/${affiliation.affiliationId}/Persons/${person.personId}`,
          active.accessToken,
        ),
      ),
    );
    initial = await authorized<IdentifierResponse[]>(
      `${CONFIG.platformUrl}/api/v1/Identifiers/expand`,
      active.accessToken,
    );
    identifiers = await discoverGraph(initial, active.accessToken);
  }
  const selections = identifiers.flatMap((identifier) =>
    (identifier.affiliations ?? [])
      .filter((a) => a.status?.toLowerCase() !== "offline")
      .flatMap((affiliation) =>
        (affiliation.persons ?? []).flatMap((person) =>
          (person.accounts ?? []).map((account) => ({ identifier, affiliation, person, account })),
        ),
      ),
  );
  const accounts = await Promise.all(
    selections.map(async ({ identifier, affiliation, person, account }): Promise<WalletAccount> => {
      const id = `${identifier.identifierId}-${affiliation.affiliationId}-${person.personId}-${account.accountId}`;
      const hidesBalance = affiliation.configuration?.hideWalletBalance ?? false;
      return {
        id,
        remoteAccountId: account.accountId,
        affiliationName: affiliation.name?.trim() || "Constructor University",
        personName: person.formattedName?.trim() || undefined,
        personType: person.type?.trim() || undefined,
        balance: account.balance,
        currency: account.currency || "EUR",
        status: account.status,
        hidesBalance,
        activities: hidesBalance
          ? []
          : await activities(
              active.accessToken,
              {
                identifierId: identifier.identifierId,
                affiliationId: affiliation.affiliationId,
                personId: person.personId,
                accountId: account.accountId,
              },
              id,
            ),
      };
    }),
  );
  accounts.sort(
    (a, b) =>
      a.affiliationName.localeCompare(b.affiliationName) ||
      (a.personName ?? "").localeCompare(b.personName ?? "") ||
      a.remoteAccountId - b.remoteAccountId,
  );
  if (!accounts.length) throw new Error("SECANDA returned no wallet accounts for this user.");
  const cards: CampusCard[] = identifiers.flatMap((identifier) =>
    (identifier.affiliations ?? []).flatMap((affiliation) =>
      (affiliation.persons ?? []).flatMap((person) =>
        (person.media ?? []).map((medium) => ({
          id: `${identifier.identifierId}-${affiliation.affiliationId}-${person.personId}-${medium.mediumId}`,
          // SECANDA displays medium.uid as the first Wallet number, separately from externalId1.
          matriculationNumber: medium.uid?.trim() || undefined,
          number: medium.externalId1?.trim() || medium.uid?.trim() || String(medium.mediumId),
          status: medium.status,
          type: medium.type,
          affiliation: affiliation.name?.trim() || "Constructor University",
          personName: person.formattedName,
          validUntil: person.metadata?.ValidityEndDate,
          libraryId: person.metadata?.LibraryId,
        })),
      ),
    ),
  );
  return { tokens: active, wallet: { accounts, selectedAccountId: accounts[0]?.id, cards } };
}

export type SecandaProfileNameUpdate = { firstName: string; lastName: string; updatedPersons: number };

export async function updateSecandaProfileName(
  tokens: SecandaTokens,
  firstName: string,
  lastName: string,
): Promise<{ tokens: SecandaTokens; wallet: WalletSnapshot; profile: SecandaProfileNameUpdate }> {
  const normalizedFirstName = firstName.trim();
  const normalizedLastName = lastName.trim();
  if (!normalizedFirstName || !normalizedLastName) throw new Error("SECANDA requires both first and last name.");

  const active = await refreshSecanda(tokens);
  const current = await authorized<SecandaProfileResponse>(`${CONFIG.platformUrl}/api/v1/profile`, active.accessToken);
  const profile: SecandaProfileResponse = {
    firstName: normalizedFirstName,
    lastName: normalizedLastName,
    gender: current.gender,
    birthdate: current.birthdate,
    address: current.address,
    postalCode: current.postalCode,
    city: current.city,
    countryCode: current.countryCode,
    languageCode: current.languageCode,
    phoneNumber: current.phoneNumber,
  };
  await authorizedPost<void>(`${CONFIG.platformUrl}/api/v1/profile`, active.accessToken, profile);
  // A successful write response alone is not enough: SECANDA can accept a
  // request while retaining the previous value. Read it back before reporting
  // success so the client never presents a temporary local-only name.
  const saved = await authorized<SecandaProfileResponse>(`${CONFIG.platformUrl}/api/v1/profile`, active.accessToken);
  if (saved.firstName?.trim() !== normalizedFirstName || saved.lastName?.trim() !== normalizedLastName) {
    throw new Error("SECANDA did not save the new name. Please try again later.");
  }

  // This is the same second step used by the original SECANDA app: after the
  // profile is saved, every eligible Owner person is refreshed so SECANDA
  // regenerates its own card preview with the new name and native typography.
  const initial = await authorized<IdentifierResponse[]>(
    `${CONFIG.platformUrl}/api/v1/Identifiers/expand`,
    active.accessToken,
  );
  const identifiers = await discoverGraph(initial, active.accessToken);
  const eligible = identifiers.flatMap((identifier) =>
    (identifier.affiliations ?? []).flatMap((affiliation) =>
      affiliation.configuration?.isUpdatePersonAllowed
        ? (affiliation.persons ?? [])
            .filter((person) => person.type?.toLowerCase() === "owner")
            .map((person) => ({ identifier, affiliation, person }))
        : [],
    ),
  );
  const refreshed = await Promise.allSettled(
    eligible.map(({ identifier, affiliation, person }) =>
      authorizedPost<void>(
        `${CONFIG.platformUrl}/api/v1/identifiers/${identifier.identifierId}/affiliations/${affiliation.affiliationId}/Persons/${person.personId}`,
        active.accessToken,
      ),
    ),
  );
  const updatedPersons = refreshed.filter((result) => result.status === "fulfilled").length;

  const namedTokens: SecandaTokens = {
    ...active,
    user: { ...active.user, fullName: `${normalizedFirstName} ${normalizedLastName}` },
  };
  // The Owner-person refresh above is fire-and-forget on SECANDA's side: it can return
  // before SECANDA has actually recomputed the card's formattedName. Returning immediately
  // risks the app briefly showing the new name and then reverting to the old one on the
  // very next wallet fetch (e.g. the periodic refresh in Wallet), because that fetch reads
  // formattedName before SECANDA finishes regenerating it. Poll until the card/account name
  // actually reflects the change (or give up after a few tries) so a reported success is real.
  const matchesNewName = (value: string | undefined) => {
    if (!value) return false;
    const normalized = value.toLowerCase();
    return (
      normalized.includes(normalizedFirstName.toLowerCase()) && normalized.includes(normalizedLastName.toLowerCase())
    );
  };
  let result = await secandaWallet(namedTokens);
  for (
    let attempt = 0;
    attempt < 5 &&
    updatedPersons > 0 &&
    !result.wallet.cards?.some((card) => matchesNewName(card.personName)) &&
    !result.wallet.accounts.some((account) => matchesNewName(account.personName));
    attempt += 1
  ) {
    await delay(800);
    result = await secandaWallet(namedTokens);
  }
  return {
    ...result,
    profile: { firstName: normalizedFirstName, lastName: normalizedLastName, updatedPersons },
  };
}

export type SecandaNameSnapshot = {
  profileFirstName?: string;
  profileLastName?: string;
  personNames: string[];
};

// Read-only diagnostic: what SECANDA is reporting right now, with no writes. Used to tell
// apart "the base /api/v1/profile record itself reverted" (something on SECANDA's side is
// overwriting the profile, e.g. a directory resync) from "only the derived card/person
// formattedName is stale" (our own refresh-before-view just needs to run again).
export async function secandaNameSnapshot(tokens: SecandaTokens): Promise<SecandaNameSnapshot> {
  // A diagnostic must never rotate a refresh token and discard its replacement.
  if (tokens.expiresAt <= Date.now())
    throw new SessionExpiredError("SECANDA access expired; refresh it through the wallet before checking names.");
  const active = tokens;
  const profile = await authorized<SecandaProfileResponse>(`${CONFIG.platformUrl}/api/v1/profile`, active.accessToken);
  const initial = await authorized<IdentifierResponse[]>(
    `${CONFIG.platformUrl}/api/v1/Identifiers/expand`,
    active.accessToken,
  );
  const identifiers = await discoverGraph(initial, active.accessToken);
  const personNames = [
    ...new Set(
      identifiers.flatMap((identifier) =>
        (identifier.affiliations ?? []).flatMap((affiliation) =>
          (affiliation.persons ?? [])
            .filter((person) => person.type?.toLowerCase() === "owner")
            .map((person) => person.formattedName)
            .filter((name): name is string => Boolean(name)),
        ),
      ),
    ),
  ];
  return { profileFirstName: profile.firstName, profileLastName: profile.lastName, personNames };
}

export type CampusCardImage = { uri: string; width: number; height: number; updatedAt: number };
export type CampusCardLayout = { front?: CampusCardImage; back?: CampusCardImage; logo?: CampusCardImage };

function pngSize(bytes: Buffer): { width: number; height: number } {
  if (
    bytes.length < 24 ||
    bytes.length > 5_000_000 ||
    !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    bytes.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new Error("Invalid PNG image.");
  }
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (!width || !height || width > 10_000 || height > 10_000) throw new Error("Invalid PNG image dimensions.");
  return { width, height };
}

export async function secandaCardLayout(
  tokens: SecandaTokens,
  cardId: string,
): Promise<{ tokens: SecandaTokens; layout: CampusCardLayout }> {
  if (!/^\d+-\d+-\d+-\d+$/u.test(cardId)) throw new Error("Invalid campus card ID.");
  const [identifierId, affiliationId, personId, mediumId] = cardId.split("-").map(Number);
  const active = await refreshSecanda(tokens);
  const graph = await authorized<IdentifierResponse[]>(
    `${CONFIG.platformUrl}/api/v1/Identifiers/expand`,
    active.accessToken,
  );
  const affiliation = graph
    .find((i) => i.identifierId === identifierId)
    ?.affiliations?.find((a) => a.affiliationId === affiliationId);
  const person = affiliation?.persons?.find((p) => p.personId === personId);
  if (!person?.media?.some((m) => m.mediumId === mediumId)) {
    const error = new Error("Campus card is not linked to this account.") as ApiError;
    error.status = 404;
    throw error;
  }
  // The name-change flow (updateSecandaProfileName) refreshes this Owner person once so
  // SECANDA regenerates the preview, but that regeneration is eventually consistent on
  // SECANDA's side and can silently fall back to an older name later. Re-issuing the same
  // refresh right before every card view keeps the previewed name self-healing instead of
  // trusting whatever SECANDA currently has cached, so a name change doesn't quietly revert.
  if (affiliation?.configuration?.isUpdatePersonAllowed && person.type?.toLowerCase() === "owner") {
    await authorizedPost<void>(
      `${CONFIG.platformUrl}/api/v1/identifiers/${identifierId}/affiliations/${affiliationId}/Persons/${personId}`,
      active.accessToken,
    ).catch(() => undefined);
  }
  const layout: CampusCardLayout = {};
  await Promise.all(
    (["front", "back"] as const).map(async (face) => {
      try {
        const url = `${CONFIG.platformUrl}/api/v1/identifiers/${identifierId}/affiliations/${affiliationId}/persons/${personId}/Media/layout?face=${face}&type=preview`;
        const response = await auditedFetch(globalThis.fetch, "secanda", "GET campus card layout", url, {
          headers: { accept: "image/png", authorization: `Bearer ${active.accessToken}` },
          signal: AbortSignal.timeout(25_000),
        });
        if (!response.ok) throw new Error(`Campus card image unavailable (${response.status}).`);
        const bytes = Buffer.from(await response.arrayBuffer());
        const { width, height } = pngSize(bytes);
        layout[face] = {
          uri: `data:image/png;base64,${bytes.toString("base64")}`,
          width,
          height,
          updatedAt: Date.now(),
        };
      } catch {
        /* A failed side must not discard the other side or an older device cache. */
      }
    }),
  );
  try {
    const response = await auditedFetch(
      globalThis.fetch,
      "secanda",
      "GET affiliation logo",
      `${CONFIG.platformUrl}/api/v1/identifiers/${identifierId}/Affiliations/${affiliationId}/logo?theme=Light`,
      {
        headers: { accept: "image/png", authorization: `Bearer ${active.accessToken}` },
        signal: AbortSignal.timeout(25_000),
      },
    );
    if (response.ok) {
      const bytes = Buffer.from(await response.arrayBuffer()),
        { width, height } = pngSize(bytes);
      layout.logo = { uri: `data:image/png;base64,${bytes.toString("base64")}`, width, height, updatedAt: Date.now() };
    }
  } catch {
    /* The card remains usable when an affiliation has no logo. */
  }
  if (!layout.front && !layout.back)
    throw new Error("SECANDA could not load your card. Saved card remains available; try again later.");
  return { tokens: active, layout };
}

export type CardValidation = {
  valid: boolean;
  status: "active" | "expired" | "notYetValid" | "needsActivation" | "inactive";
  checkedAt: number;
  validUntil?: string;
};
export function cardValidity(
  person: PersonResponse,
  medium: { status?: string },
  configuration: AffiliationResponse["configuration"],
  now = Date.now(),
): CardValidation {
  const end = person.metadata?.ValidityEndDate,
    start = person.metadata?.ValidityStartDate;
  // The original app treats validity as whole campus calendar days, including
  // the final day. Comparing Berlin dates also handles winter and DST changes.
  const campusDay = (value: number) =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Berlin",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  const validityDay = (value: string | undefined) => {
    if (!value) return undefined;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed)
      ? /^\d{4}-\d{2}-\d{2}/u.test(value)
        ? value.slice(0, 10)
        : campusDay(parsed)
      : undefined;
  };
  const today = campusDay(now),
    endDay = validityDay(end),
    startDay = validityDay(start);
  const status: CardValidation["status"] =
    endDay && endDay < today
      ? "expired"
      : startDay && startDay > today
        ? "notYetValid"
        : configuration?.selfActivationAllowed && person.metadata?.CategoryName === configuration.defaultCategoryName
          ? "needsActivation"
          : medium.status?.toLowerCase() === "active"
            ? "active"
            : "inactive";
  return { valid: status === "active", status, checkedAt: now, validUntil: end };
}
export async function validateSecandaCard(
  tokens: SecandaTokens,
  cardId: string,
): Promise<{ tokens: SecandaTokens; validation: CardValidation }> {
  if (!/^\d+-\d+-\d+-\d+$/u.test(cardId)) throw new Error("Invalid campus card ID.");
  const active = await refreshSecanda(tokens);
  const [identifierId, affiliationId, personId, mediumId] = cardId.split("-").map(Number);
  const initial = await authorized<IdentifierResponse[]>(
    `${CONFIG.platformUrl}/api/v1/Identifiers/expand`,
    active.accessToken,
  );
  const linked = initial
    .find((i) => i.identifierId === identifierId)
    ?.affiliations?.find((a) => a.affiliationId === affiliationId);
  if (!linked?.persons?.some((p) => p.personId === personId && p.media?.some((m) => m.mediumId === mediumId))) {
    const error = new Error("Card is not linked to this account.") as ApiError;
    error.status = 404;
    throw error;
  }
  const persons = await authorized<PersonResponse[]>(
    `${CONFIG.platformUrl}/api/v1/identifiers/${identifierId}/affiliations/${affiliationId}/Persons/expand`,
    active.accessToken,
  );
  const person = persons.find((p) => p.personId === personId),
    medium = person?.media?.find((m) => m.mediumId === mediumId);
  if (!person || !medium) throw new Error("SECANDA could not verify this card.");
  return { tokens: active, validation: cardValidity(person, medium, linked.configuration) };
}

async function binaryRequest(url: string, accessToken: string): Promise<{ contentType: string; body: Buffer }> {
  const target = new URL(url);
  const response = await auditedFetch(globalThis.fetch, "secanda", `GET ${target.hostname}${target.pathname}`, url, {
    headers: {
      accept: "application/json, text/csv, application/pdf",
      authorization: `Bearer ${accessToken}`,
      "accept-language": "en-US,en",
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const error = new Error(`SECANDA request failed (HTTP ${response.status}).`) as ApiError;
    error.status = response.status;
    try {
      error.data = JSON.parse(await response.text());
    } catch {
      /* non-JSON body */
    }
    throw error;
  }
  return {
    contentType: response.headers.get("content-type") ?? "application/octet-stream",
    body: Buffer.from(await response.arrayBuffer()),
  };
}

function isoDay(value: string | undefined, fallback: string): string {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : fallback;
}

export async function exportSecandaLedger(
  tokens: SecandaTokens,
  query: LedgerQuery,
): Promise<{ tokens: SecandaTokens; export: LedgerExport }> {
  const active = await refreshSecanda(tokens);
  const params = new URLSearchParams({
    startDate: isoDay(query.from, "2000-01-01"),
    endDate: isoDay(query.to, new Date().toISOString().slice(0, 10)),
    fileType: query.fileType,
    languageCode: query.languageCode ?? "en",
  });
  const file = await binaryRequest(`${CONFIG.platformUrl}/api/v1/Transactions/export?${params}`, active.accessToken);
  return {
    tokens: active,
    export: {
      contentType: (file.contentType.split(";")[0] || "application/octet-stream").trim(),
      fileName: `campusplus-statement.${query.fileType === "Csv" ? "csv" : "pdf"}`,
      body: file.body,
    },
  };
}

export async function secandaTransactionReceipt(
  tokens: SecandaTokens,
  path: { identifierId: number; affiliationId: number; personId: number; accountId: number },
  transactionId: string,
): Promise<{ tokens: SecandaTokens; receipt: LedgerExport }> {
  if (!/^\d+$/.test(transactionId)) throw new Error("Invalid SECANDA transaction ID.");
  const active = await refreshSecanda(tokens);
  const url = `${CONFIG.platformUrl}/api/v1/identifiers/${path.identifierId}/affiliations/${path.affiliationId}/persons/${path.personId}/accounts/${path.accountId}/Transactions/${transactionId}/export?fileType=Pdf&languageCode=en`;
  const file = await binaryRequest(url, active.accessToken);
  return {
    tokens: active,
    receipt: { contentType: "application/pdf", fileName: `campusplus-receipt-${transactionId}.pdf`, body: file.body },
  };
}

async function paymentRequest<T>(
  path: string,
  accessToken: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return jsonRequest<T>(`${CONFIG.paymentUrl}${path}`, {
    method,
    headers: {
      accept: "application/json",
      "accept-language": "en-US,en",
      authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
}

function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

function delay(ms: unknown, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  const value = Number(ms);
  const duration = Number.isFinite(value) ? Math.min(Math.max(value, 100), 60_000) : 1_000;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, duration);
    const cancel = () => {
      clearTimeout(timeout);
      reject(abortError());
    };
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

async function withTransientRetries<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  let retryCount = 0;
  while (true) {
    try {
      return await operation();
    } catch (cause) {
      if (signal?.aborted) throw cause;
      const status = (cause as ApiError).status;
      const transient = status === undefined || (status >= 500 && status <= 599);
      if (!transient || retryCount >= 3) throw cause;
      await delay(500 * 2 ** retryCount, signal);
      retryCount += 1;
    }
  }
}

/**
 * Total time spent waiting for a receipt to materialise after SECANDA reports
 * `paid`. The settlement race it covers resolves in well under a second, while
 * dining terminals never publish a detail resource at all. Bounding this by the
 * clock keeps the real race covered without making every dining payment sit on
 * a spinner for the full retry ladder after the money already moved.
 */
const PAYMENT_DETAIL_SETTLEMENT_BUDGET_MS = 5_000;

async function settledPaymentDetail(
  paymentId: string,
  accessToken: string,
  budgetMs = PAYMENT_DETAIL_SETTLEMENT_BUDGET_MS,
): Promise<PaymentDetail> {
  // The official client requests the singular `detail` route. Keep the plural
  // fallback for deployments that exposed that older variant, so a
  // materialized receipt is not missed.
  const paths = [
    `/v1/payments/${encodeURIComponent(paymentId)}/detail`,
    `/v1/payments/${encodeURIComponent(paymentId)}/details`,
  ];
  const deadline = Date.now() + budgetMs;
  for (let attempt = 0; ; attempt += 1) {
    let lastCause: unknown;
    for (const path of paths) {
      try {
        return await paymentRequest<PaymentDetail>(path, accessToken);
      } catch (cause) {
        lastCause = cause;
        const status = (cause as ApiError).status;
        if (status !== 404 && status !== undefined && !(status >= 500 && status <= 599)) throw cause;
      }
    }
    const status = (lastCause as ApiError | undefined)?.status;
    const mayStillSettle = status === 404 || status === undefined || (status >= 500 && status <= 599);
    const backoffMs = Math.min(250 * 2 ** attempt, 3_000);
    if (!mayStillSettle || Date.now() + backoffMs >= deadline) {
      throw lastCause ?? new Error("SECANDA payment detail is unavailable.");
    }
    await delay(backoffMs);
  }
}

function paymentDetailError(cause: unknown): string {
  const status = (cause as ApiError).status;
  return status === undefined ? "request_failed" : `http_${status}`;
}

async function singlePaymentDetailAttempt(paymentId: string, accessToken: string): Promise<PaymentDetail> {
  const singular = `/v1/payments/${encodeURIComponent(paymentId)}/detail`;
  const plural = `/v1/payments/${encodeURIComponent(paymentId)}/details`;
  try {
    return await paymentRequest<PaymentDetail>(singular, accessToken);
  } catch (cause) {
    if ((cause as ApiError).status === 404) return paymentRequest<PaymentDetail>(plural, accessToken);
    throw cause;
  }
}

async function finalPaymentReceipt(
  active: SecandaTokens,
  paymentId: string,
  status: "paid" | "completed",
  onProgress?: (progress: PaymentProgress) => void,
  /**
   * Whether to sit through the paid-to-detail settlement ladder.
   *
   * The terminal status is the authoritative outcome; the receipt is optional
   * decoration. Blocking the payment response on it made every operation whose
   * detail never materialises — which is every dining terminal on this tenant —
   * hold the user on a spinner after their money had already moved. The
   * payment path therefore makes one quick attempt, and the separate recovery
   * route waits out the real settlement race in the background.
   */
  waitForSettlement = false,
): Promise<PaymentReceipt> {
  let detail: PaymentDetail = {};
  try {
    detail =
      status === "paid" && waitForSettlement
        ? await settledPaymentDetail(paymentId, active.accessToken)
        : await singlePaymentDetailAttempt(paymentId, active.accessToken);
    onProgress?.({ paymentId, status, detail, observedAt: Date.now() });
  } catch (cause) {
    onProgress?.({ paymentId, status, detailError: paymentDetailError(cause), observedAt: Date.now() });
  }
  const amount = detail.amount === undefined ? undefined : Math.abs(Number(detail.amount));
  const detailAvailable = Boolean(
    detail.amount !== undefined || detail.currency?.trim() || detail.purpose?.trim() || detail.receipt?.trim(),
  );
  return {
    paymentId,
    reference: detail.receipt?.trim() || paymentId,
    merchant: detail.purpose?.trim() || "Constructor campus terminal",
    amount: Number.isFinite(amount) ? amount : undefined,
    currency: detail.currency?.trim() || "EUR",
    detailAvailable,
    outcome: status,
    paidAt: Date.now(),
  };
}

export async function recoverSecandaPayment(
  tokens: SecandaTokens,
  paymentId: string,
  onProgress?: (progress: PaymentProgress) => void,
): Promise<{ tokens: SecandaTokens; receipt: PaymentReceipt }> {
  const id = paymentId.trim();
  if (!id) throw new CampusNetError("Payment ID is required.", 400, "INVALID_PAYMENT_ID");
  const active = await refreshSecanda(tokens);
  const state = await withTransientRetries(() =>
    paymentRequest<Record<string, unknown>>(`/v1/payments/${encodeURIComponent(id)}/status`, active.accessToken),
  );
  const status = (state.status as string | undefined)?.toLowerCase();
  if (status !== "paid" && status !== "completed")
    throw new CampusNetError("The terminal operation is not complete yet.", 409, "PAYMENT_NOT_FINAL");
  onProgress?.({ paymentId: id, status, observedAt: Date.now(), raw: state });
  // This route is the deliberate, off-the-critical-path place to wait out a
  // settlement race: the payment result is already on screen by now.
  return { tokens: active, receipt: await finalPaymentReceipt(active, id, status, onProgress, true) };
}

export async function payWithSecanda(
  tokens: SecandaTokens,
  qrPayload: string,
  onProgress?: (progress: PaymentProgress) => void,
  signal?: AbortSignal,
): Promise<{ tokens: SecandaTokens; receipt: PaymentReceipt }> {
  const qr = qrPayload.trim();
  if (!qr || Buffer.byteLength(qr) > 8_192)
    throw new CampusNetError("This is not a valid terminal QR code.", 400, "INVALID_TERMINAL_QR");
  const active = await refreshSecanda(tokens);
  const deadline = Date.now() + 5 * 60_000;
  let paymentId = "";
  try {
    while (!paymentId) {
      if (signal?.aborted) throw abortError();
      if (Date.now() > deadline)
        throw new CampusNetError("The terminal timed out. Scan the code again.", 504, "PAYMENT_TIMEOUT");
      try {
        const response = await paymentRequest<Record<string, unknown>>(
          "/v1/sessions/checkin",
          active.accessToken,
          "POST",
          { token: qr },
          signal,
        );
        paymentId = String(response.id ?? "").trim();
        if (!paymentId)
          throw new CampusNetError("The terminal returned an invalid session.", 502, "INVALID_PAYMENT_SESSION");
        // Persist the whole check-in payload: for dining-terminal operations the
        // amount is not exposed by any later customer endpoint, so the raw body
        // is the only place an amount could still surface.
        onProgress?.({ paymentId, status: "created", observedAt: Date.now(), raw: response });
      } catch (cause) {
        if (signal?.aborted) throw cause;
        const error = cause as ApiError;
        if (error.status === 409) {
          await delay((error.data as { interval?: unknown })?.interval, signal);
          continue;
        }
        if (error.status === 400)
          throw new CampusNetError(
            "This terminal operation has already been processed.",
            409,
            "PAYMENT_ALREADY_PROCESSED",
          );
        if (error.status === 404)
          throw new CampusNetError("This is not a valid terminal QR code.", 400, "INVALID_TERMINAL_QR");
        if (error.status === 422)
          throw new CampusNetError("The terminal session expired. Scan the code again.", 410, "PAYMENT_EXPIRED");
        throw cause;
      }
    }
    while (Date.now() <= deadline) {
      if (signal?.aborted) throw abortError();
      let state: Record<string, unknown>;
      try {
        state = await withTransientRetries(
          () =>
            paymentRequest<Record<string, unknown>>(
              `/v1/payments/${encodeURIComponent(paymentId)}/status`,
              active.accessToken,
              "GET",
              undefined,
              signal,
            ),
          signal,
        );
      } catch (cause) {
        if (signal?.aborted) throw cause;
        if ((cause as ApiError).status === 404) {
          onProgress?.({ paymentId, status: "rejected", observedAt: Date.now(), raw: { httpStatus: 404 } });
          throw new CampusNetError("The terminal rejected the operation.", 409, "PAYMENT_REJECTED");
        }
        throw cause;
      }
      const status = (state.status as string | undefined)?.trim().toLowerCase() as PaymentStatus | undefined;
      if (status) onProgress?.({ paymentId, status, observedAt: Date.now(), raw: state });
      if (status === "rejected")
        throw new CampusNetError("The terminal rejected the operation.", 409, "PAYMENT_REJECTED");
      if (status === "expired")
        throw new CampusNetError("The terminal session expired. Scan the code again.", 410, "PAYMENT_EXPIRED");
      if (status === "aborted") throw new CampusNetError("The operation was cancelled.", 409, "PAYMENT_CANCELLED");
      if (status === "paid" || status === "completed") {
        return { tokens: active, receipt: await finalPaymentReceipt(active, paymentId, status, onProgress) };
      }
      if (!status || !["created", "processing", "authorized"].includes(status))
        throw new CampusNetError("The terminal returned an invalid status.", 502, "INVALID_PAYMENT_STATUS");
      await delay(state.interval, signal);
    }
    await paymentRequest(`/v1/payments/${encodeURIComponent(paymentId)}/abort`, active.accessToken, "POST").catch(
      () => undefined,
    );
    throw new CampusNetError("The terminal timed out. Scan the code again.", 504, "PAYMENT_TIMEOUT");
  } catch (cause) {
    if (signal?.aborted) {
      if (paymentId)
        await paymentRequest(`/v1/payments/${encodeURIComponent(paymentId)}/abort`, active.accessToken, "POST").catch(
          () => undefined,
        );
      throw new CampusNetError("The operation was cancelled.", 409, "PAYMENT_CANCELLED");
    }
    if (cause instanceof CampusNetError) throw cause;
    if (paymentId) {
      throw new CampusNetError(
        "SECANDA accepted the terminal operation, but KOPIA could not confirm the result. Do not retry until you check the terminal or your activity.",
        502,
        "PAYMENT_RESULT_UNKNOWN",
      );
    }
    throw new CampusNetError("The terminal operation could not be completed. Try again.", 502, "PAYMENT_UNAVAILABLE");
  }
}

export async function revokeSecanda(tokens: SecandaTokens): Promise<void> {
  const clientSecret = process.env.SECANDA_CLIENT_SECRET ?? "";
  if (!clientSecret) throw new Error("SECANDA_CLIENT_SECRET is not configured on the server.");
  await Promise.allSettled(
    [tokens.refreshToken, tokens.idToken].filter(Boolean).map((token) =>
      jsonRequest(CONFIG.revokeUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token, client_id: CONFIG.clientId, client_secret: clientSecret }),
      }),
    ),
  );
}
