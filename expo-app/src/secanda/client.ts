import * as AuthSession from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import { fetch } from "expo/fetch";
import { Platform } from "react-native";
import { apiBaseUrl } from "@/api/client";
import { apiHostLabel } from "@/api/base-url";
import { isNameResolutionFailure, withTransportRetries } from "@/api/transport-retry";
import { diagnostics } from "@/diagnostics/client-log";
import { shouldAutoReportApiFailure } from "@/diagnostics/policy";
import { SECANDA, SECANDA_DISCOVERY } from "./config";
import type {
  CampusCardLayout,
  CardValidation,
  BalanceShareGrant,
  BalanceShareMode,
  DelegatedPaymentRequest,
  PaymentReceipt,
  SecandaSession,
  WalletFriend,
  WalletSnapshot,
} from "./types";

WebBrowser.maybeCompleteAuthSession();

type ServerError = { error?: { code?: string; message?: string } };

export class WalletAuthorizationExpiredError extends Error {}

type SessionEnvelope<T> = { data: T; sessionToken: string; user?: SecandaSession["user"] };

async function serverRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "DELETE";
    body?: unknown;
    sessionToken?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    retryTransport?: boolean;
  } = {},
): Promise<T> {
  const startedAt = Date.now();
  const operation = `${options.method ?? "GET"} ${path.split("?")[0]}`;
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  else options.signal?.addEventListener("abort", onAbort, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? 90_000);
  let response: Response;
  // Wallet reads are safe to repeat after a DNS or connection blip. Anything
  // that starts or advances a terminal operation is never replayed here: the
  // server owns that retry, so the user cannot be charged twice.
  const mayRetry = options.retryTransport ?? (options.method ?? "GET") === "GET";
  try {
    response = await withTransportRetries(
      () =>
        fetch(`${apiBaseUrl()}${path}`, {
          method: options.method ?? "GET",
          signal: controller.signal,
          headers: {
            accept: "application/json",
            ...(options.body === undefined ? {} : { "content-type": "application/json" }),
            ...(options.sessionToken ? { authorization: `Bearer ${options.sessionToken}` } : {}),
          },
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
        }),
      {
        attempts: mayRetry ? 3 : 1,
        signal: controller.signal,
        onRetry: ({ attempt, delayMs, cause }) => {
          diagnostics.record("info", "secanda-api", "SECANDA bridge transport retry scheduled", {
            operation,
            attempt,
            delayMs,
            resolverFailure: isNameResolutionFailure(cause),
          });
        },
      },
    );
  } catch (cause) {
    const failureMeta = {
      operation,
      durationMs: Date.now() - startedAt,
      timedOut,
      resolverFailure: isNameResolutionFailure(cause),
      apiHost: apiHostLabel(),
      cause: cause instanceof Error ? cause.message : String(cause),
    };
    diagnostics.record("warn", "secanda-api", "SECANDA bridge transport failed", failureMeta);
    if (shouldAutoReportApiFailure(null, Boolean(options.signal?.aborted))) {
      diagnostics.capture(new Error(`${operation} transport failed`), "secanda-api-transport", false, failureMeta);
    }
    if (timedOut) throw new Error("SECANDA took too long to respond. Try again.");
    if (options.signal?.aborted) throw new Error("The payment was cancelled.");
    if (isNameResolutionFailure(cause)) {
      throw new Error("KOPIA cannot reach the network right now. Check your Wi-Fi or mobile data and try again.");
    }
    throw cause;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", onAbort);
  }
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as T & ServerError;
  diagnostics.record(
    response.ok ? "info" : "warn",
    "secanda-api",
    response.ok ? "SECANDA bridge request completed" : "SECANDA bridge request rejected",
    {
      operation,
      status: response.status,
      durationMs: Date.now() - startedAt,
    },
  );
  if (shouldAutoReportApiFailure(response.status)) {
    diagnostics.capture(new Error(`${operation} failed with HTTP ${response.status}`), "secanda-api-response", false, {
      operation,
      status: response.status,
      durationMs: Date.now() - startedAt,
    });
  }
  if (!response.ok) {
    const message = body.error?.message ?? `SECANDA request failed (HTTP ${response.status}).`;
    if (path === "/v1/secanda/wallet" && response.status === 401 && body.error?.code === "SESSION_EXPIRED") {
      throw new WalletAuthorizationExpiredError(message);
    }
    throw new Error(message);
  }
  return body;
}

export async function linkSecanda(email: string, appSessionToken?: string | null): Promise<SecandaSession> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail.includes("@")) throw new Error("Enter the email connected to Constructor Campus+.");
  if (Platform.OS === "web") throw new Error("SECANDA linking must be completed in the iOS or Android app.");
  const request = new AuthSession.AuthRequest({
    clientId: SECANDA.clientId,
    responseType: AuthSession.ResponseType.Code,
    redirectUri: SECANDA.redirectUri,
    scopes: [...SECANDA.scopes],
    usePKCE: true,
    codeChallengeMethod: AuthSession.CodeChallengeMethod.S256,
    prompt: AuthSession.Prompt.Login,
    extraParams: { customPrompt: "login", login_hint: normalizedEmail, email: normalizedEmail },
  });
  const result = await request.promptAsync(SECANDA_DISCOVERY);
  if (result.type === "cancel" || result.type === "dismiss") throw new Error("SECANDA sign-in was cancelled.");
  if (result.type === "error")
    throw new Error(result.params.error_description ?? result.params.error ?? "SECANDA sign-in failed.");
  if (result.type !== "success" || !result.params.code || !request.codeVerifier)
    throw new Error("SECANDA returned an invalid authorization response.");
  const response = await serverRequest<SessionEnvelope<{ user: SecandaSession["user"] }>>("/v1/secanda/link", {
    method: "POST",
    body: {
      code: result.params.code,
      codeVerifier: request.codeVerifier,
      redirectUri: SECANDA.redirectUri,
      email: normalizedEmail,
      appSessionToken: appSessionToken ?? undefined,
    },
    timeoutMs: 45_000,
  });
  return { sessionToken: response.sessionToken, user: response.data.user };
}

export async function attachSecanda(session: SecandaSession, appSessionToken: string): Promise<void> {
  await serverRequest("/v1/secanda/attach", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { appSessionToken },
    timeoutMs: 15_000,
  });
}

export async function linkedSecanda(appSessionToken: string): Promise<SecandaSession | null> {
  return (
    await serverRequest<{ data: SecandaSession | null }>("/v1/account/secanda/session", {
      sessionToken: appSessionToken,
      timeoutMs: 15_000,
    })
  ).data;
}

export async function fetchWallet(
  session: SecandaSession,
): Promise<{ session: SecandaSession; wallet: WalletSnapshot }> {
  const response = await serverRequest<SessionEnvelope<WalletSnapshot>>("/v1/secanda/wallet", {
    sessionToken: session.sessionToken,
    timeoutMs: 120_000,
  });
  return {
    session: { sessionToken: response.sessionToken, user: response.user ?? session.user },
    wallet: response.data,
  };
}

export async function completeSecandaPayment(
  session: SecandaSession,
  qrPayload: string,
  signal?: AbortSignal,
): Promise<{ session: SecandaSession; receipt: PaymentReceipt }> {
  const response = await serverRequest<SessionEnvelope<PaymentReceipt>>("/v1/secanda/pay", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { qrPayload },
    signal,
    timeoutMs: 330_000,
  });
  return { session: { ...session, sessionToken: response.sessionToken }, receipt: response.data };
}

export async function recoverSecandaPaymentDetail(
  session: SecandaSession,
  paymentId: string,
  signal?: AbortSignal,
): Promise<{ session: SecandaSession; receipt: PaymentReceipt }> {
  const response = await serverRequest<SessionEnvelope<PaymentReceipt>>(
    `/v1/secanda/payments/${encodeURIComponent(paymentId)}/detail`,
    {
      sessionToken: session.sessionToken,
      signal,
      timeoutMs: 30_000,
    },
  );
  return { session: { ...session, sessionToken: response.sessionToken }, receipt: response.data };
}

export async function revokeSecanda(session: SecandaSession): Promise<void> {
  await serverRequest("/v1/secanda/session", {
    method: "DELETE",
    sessionToken: session.sessionToken,
    timeoutMs: 30_000,
  });
}

export async function fetchWalletFriends(session: SecandaSession): Promise<WalletFriend[]> {
  return (
    await serverRequest<SessionEnvelope<WalletFriend[]>>("/v1/secanda/friends", { sessionToken: session.sessionToken })
  ).data;
}

export async function fetchPaymentRequests(
  session: SecandaSession,
  direction: "incoming" | "outgoing",
): Promise<DelegatedPaymentRequest[]> {
  return (
    await serverRequest<SessionEnvelope<DelegatedPaymentRequest[]>>(`/v1/secanda/payment-requests/${direction}`, {
      sessionToken: session.sessionToken,
    })
  ).data;
}

export async function approvePaymentRequest(session: SecandaSession, id: string): Promise<PaymentReceipt> {
  return (
    await serverRequest<SessionEnvelope<PaymentReceipt>>(
      `/v1/secanda/payment-requests/${encodeURIComponent(id)}/approve`,
      { method: "POST", sessionToken: session.sessionToken, timeoutMs: 330_000 },
    )
  ).data;
}

export async function rejectPaymentRequest(session: SecandaSession, id: string): Promise<void> {
  await serverRequest(`/v1/secanda/payment-requests/${encodeURIComponent(id)}/reject`, {
    method: "POST",
    sessionToken: session.sessionToken,
  });
}

export async function createBalanceShare(
  session: SecandaSession,
  recipientId: string,
  mode: BalanceShareMode,
): Promise<BalanceShareGrant> {
  return (
    await serverRequest<SessionEnvelope<BalanceShareGrant>>("/v1/secanda/balance-shares", {
      method: "POST",
      sessionToken: session.sessionToken,
      body: { recipientId, mode },
    })
  ).data;
}

export async function fetchBalanceShares(
  session: SecandaSession,
  direction: "incoming" | "outgoing",
): Promise<BalanceShareGrant[]> {
  return (
    await serverRequest<SessionEnvelope<BalanceShareGrant[]>>(`/v1/secanda/balance-shares/${direction}`, {
      sessionToken: session.sessionToken,
    })
  ).data;
}

export async function revokeBalanceShare(session: SecandaSession, id: string): Promise<void> {
  await serverRequest(`/v1/secanda/balance-shares/${encodeURIComponent(id)}`, {
    method: "DELETE",
    sessionToken: session.sessionToken,
  });
}

export async function payWithBalanceShare(
  session: SecandaSession,
  id: string,
  qrPayload: string,
  signal?: AbortSignal,
): Promise<{ session: SecandaSession; receipt: PaymentReceipt }> {
  const response = await serverRequest<SessionEnvelope<PaymentReceipt>>(
    `/v1/secanda/balance-shares/${encodeURIComponent(id)}/pay`,
    {
      method: "POST",
      sessionToken: session.sessionToken,
      body: { qrPayload },
      signal,
      timeoutMs: 330_000,
    },
  );
  return {
    session: { ...session, sessionToken: response.sessionToken },
    receipt: response.data,
  };
}

export async function fetchCampusCardLayout(
  session: SecandaSession,
  cardId: string,
  signal?: AbortSignal,
): Promise<CampusCardLayout> {
  return (
    await serverRequest<SessionEnvelope<CampusCardLayout>>(`/v1/secanda/cards/${encodeURIComponent(cardId)}/layout`, {
      sessionToken: session.sessionToken,
      signal,
      timeoutMs: 60_000,
    })
  ).data;
}

export async function updateSecandaName(
  session: SecandaSession,
  firstName: string,
  lastName: string,
): Promise<{
  session: SecandaSession;
  wallet: WalletSnapshot;
  profile: { firstName: string; lastName: string; updatedPersons: number };
}> {
  const response = await serverRequest<
    SessionEnvelope<{
      wallet: WalletSnapshot;
      profile: { firstName: string; lastName: string; updatedPersons: number };
    }>
  >("/v1/secanda/profile/name", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { firstName, lastName },
    timeoutMs: 120_000,
  });
  return {
    session: {
      sessionToken: response.sessionToken,
      user: response.user ?? { ...session.user, fullName: `${firstName.trim()} ${lastName.trim()}` },
    },
    wallet: response.data.wallet,
    profile: response.data.profile,
  };
}

export async function validateCampusCard(
  session: SecandaSession,
  cardId: string,
  signal?: AbortSignal,
): Promise<CardValidation> {
  return (
    await serverRequest<SessionEnvelope<CardValidation>>(`/v1/secanda/cards/${encodeURIComponent(cardId)}/validation`, {
      sessionToken: session.sessionToken,
      signal,
      timeoutMs: 60_000,
    })
  ).data;
}
