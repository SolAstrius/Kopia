import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  attachSecanda,
  completeSecandaPayment,
  fetchWallet,
  linkedSecanda,
  linkSecanda,
  recoverSecandaPaymentDetail,
  revokeSecanda,
  updateSecandaName,
  WalletAuthorizationExpiredError,
} from "./client";
import {
  clearSecandaSession,
  loadSecandaOwner,
  loadSecandaSession,
  saveSecandaOwner,
  saveSecandaSession,
} from "./session-storage";
import { cacheStorage } from "@/cache/cache-storage";
import type { PaymentReceipt, SecandaSession, WalletSnapshot } from "./types";
import { useSession } from "@/auth/use-session";
type SecandaContextValue = {
  session: SecandaSession | null;
  wallet: WalletSnapshot | null;
  updatedAt: number | null;
  cardRevision: number;
  isRestoring: boolean;
  isBusy: boolean;
  isPaying: boolean;
  error: string | null;
  link: (email: string) => Promise<void>;
  refresh: () => Promise<void>;
  unlink: () => Promise<void>;
  updateName: (firstName: string, lastName: string) => Promise<void>;
  selectAccount: (id: string) => void;
  pay: (
    payload: string,
    signal?: AbortSignal,
    onLateReceipt?: (receipt: PaymentReceipt) => void,
  ) => Promise<PaymentReceipt>;
};
export const SecandaContext = createContext<SecandaContextValue | null>(null);
const cacheKey = (id: string) => `campusplus.wallet.v1.${id}`;
export function SecandaProvider({ children }: { children: ReactNode }) {
  const { sessionToken: appSessionToken, user } = useSession();
  const campusUser = user?.username?.trim().toLocaleLowerCase("en") ?? null;
  // CampusNet username that owns the SECANDA session on this device (null: unknown or not linked).
  const [owner, setOwner] = useState<string | null>(null);
  const [session, setSession] = useState<SecandaSession | null>(null);
  const [wallet, setWallet] = useState<WalletSnapshot | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [cardRevision, setCardRevision] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const writes = useRef(Promise.resolve());
  const attachedAppSession = useRef<string | null>(null);
  const write = useCallback((action: () => Promise<void>) => {
    const next = writes.current.catch(() => undefined).then(action);
    writes.current = next.catch(() => undefined);
    return next;
  }, []);
  const apply = useCallback(
    async (result: { session: SecandaSession; wallet: WalletSnapshot }, stamp: number) => {
      if (generation.current !== stamp) return;
      const now = Date.now();
      setSession(result.session);
      setWallet((current) => ({
        ...result.wallet,
        selectedAccountId: result.wallet.accounts.some((item) => item.id === current?.selectedAccountId)
          ? current?.selectedAccountId
          : result.wallet.selectedAccountId,
      }));
      setUpdatedAt(now);
      await write(async () => {
        if (generation.current !== stamp) return;
        await saveSecandaSession(result.session);
        await cacheStorage.setItem(
          cacheKey(result.session.user.id),
          JSON.stringify({ wallet: result.wallet, updatedAt: now }),
        );
      });
    },
    [write],
  );
  const readWallet = useCallback(
    async (walletSession: SecandaSession, stamp: number, isActive: () => boolean = () => true) => {
      try {
        const result = await fetchWallet(walletSession);
        if (isActive()) await apply(result, stamp);
      } catch (cause) {
        if (!(cause instanceof WalletAuthorizationExpiredError)) throw cause;
        if (!isActive() || stamp !== generation.current) return;

        ++generation.current;
        setSession(null);
        setOwner(null);
        setWallet(null);
        setUpdatedAt(null);
        setIsRestoring(false);
        setIsBusy(false);
        setIsPaying(false);
        setError(cause.message);
        await write(async () => {
          await clearSecandaSession();
          await cacheStorage.removeItem(cacheKey(walletSession.user.id));
        }).catch(() => undefined);
      }
    },
    [apply, write],
  );
  useEffect(() => {
    let active = true;
    const stamp = generation.current;
    void (async () => {
      try {
        const stored = await loadSecandaSession();
        if (!active || stamp !== generation.current || !stored) return;
        if (stored.sessionToken.startsWith("kp1.secanda.")) {
          setError("Link your campus card again.");
          await write(async () => {
            await clearSecandaSession();
            await cacheStorage.removeItem(cacheKey(stored.user.id));
          });
          return;
        }
        const storedOwner = await loadSecandaOwner();
        if (!active || stamp !== generation.current) return;
        setSession(stored);
        setOwner(storedOwner);
        try {
          const raw = await cacheStorage.getItem(cacheKey(stored.user.id));
          const saved = JSON.parse(raw ?? "null");
          if (
            active &&
            stamp === generation.current &&
            Array.isArray(saved?.wallet?.accounts) &&
            typeof saved.updatedAt === "number"
          ) {
            setWallet(saved.wallet);
            setUpdatedAt(saved.updatedAt);
          }
        } catch {
          /* a bad optional cache does not prevent wallet access */
        }
        if (!active || stamp !== generation.current) return;
        setIsRestoring(false);
        setIsBusy(true);
        await readWallet(stored, stamp, () => active);
      } catch (cause) {
        if (active && stamp === generation.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "SECANDA could not be refreshed. Saved card details remain available.",
          );
      } finally {
        if (active && stamp === generation.current) {
          setIsRestoring(false);
          setIsBusy(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [readWallet, write]);
  // The SECANDA session belongs to the CampusNet account that linked it. It survives sign-out and
  // session expiry; only a sign-in to a different CampusNet account removes it from this device.
  // Sessions saved before ownership was recorded are adopted by the first account seen.
  useEffect(() => {
    if (isRestoring || !session || !campusUser || owner === campusUser) return;
    if (owner === null) {
      setOwner(campusUser);
      void write(() => saveSecandaOwner(campusUser));
      return;
    }
    const stale = session;
    ++generation.current;
    attachedAppSession.current = null;
    setSession(null);
    setOwner(null);
    setWallet(null);
    setUpdatedAt(null);
    setIsBusy(false);
    setIsPaying(false);
    setError(null);
    void write(async () => {
      await clearSecandaSession();
      await cacheStorage.removeItem(cacheKey(stale.user.id));
    });
  }, [campusUser, isRestoring, owner, session, write]);
  useEffect(() => {
    if (!appSessionToken || !campusUser || isRestoring || attachedAppSession.current === appSessionToken) return;
    // Never attach another account's wallet to this CampusNet session; the ownership check runs first.
    if (session && owner !== campusUser) return;
    attachedAppSession.current = appSessionToken;
    const stamp = generation.current;
    void (async () => {
      try {
        if (session) await attachSecanda(session, appSessionToken);
        else {
          const linked = await linkedSecanda(appSessionToken);
          if (linked && stamp === generation.current) {
            setSession(linked);
            setOwner(campusUser);
            await write(async () => {
              await saveSecandaSession(linked);
              await saveSecandaOwner(campusUser);
            });
            setIsBusy(true);
            await readWallet(linked, stamp);
          }
        }
      } catch {
        /* Linking is retried after the next account sign-in; the local wallet remains usable. */
      } finally {
        if (stamp === generation.current) setIsBusy(false);
      }
    })();
  }, [appSessionToken, readWallet, campusUser, isRestoring, owner, session, write]);
  const link = useCallback(
    async (email: string) => {
      const stamp = ++generation.current;
      setIsBusy(true);
      setError(null);
      try {
        const linked = await linkSecanda(email, appSessionToken);
        if (stamp !== generation.current) return;
        // Persist authorization before optional wallet discovery, so an outage never discards a valid login.
        await write(async () => {
          await saveSecandaSession(linked);
          if (campusUser) await saveSecandaOwner(campusUser);
        });
        setSession(linked);
        setOwner(campusUser);
        setWallet(null);
        setUpdatedAt(null);
        await readWallet(linked, stamp);
      } catch (cause) {
        if (stamp === generation.current)
          setError(cause instanceof Error ? cause.message : "SECANDA could not be linked.");
        throw cause;
      } finally {
        if (stamp === generation.current) {
          setIsBusy(false);
          setIsRestoring(false);
        }
      }
    },
    [appSessionToken, readWallet, campusUser, write],
  );
  const refresh = useCallback(async () => {
    if (!session) return;
    const stamp = generation.current;
    setIsBusy(true);
    setError(null);
    try {
      await readWallet(session, stamp);
    } catch (cause) {
      if (stamp === generation.current)
        setError(cause instanceof Error ? cause.message : "SECANDA could not be refreshed.");
    } finally {
      if (stamp === generation.current) setIsBusy(false);
    }
  }, [session, readWallet]);
  const updateName = useCallback(
    async (firstName: string, lastName: string) => {
      if (!session) throw new Error("Link SECANDA before changing your card name.");
      const stamp = generation.current;
      setIsBusy(true);
      setError(null);
      try {
        const result = await updateSecandaName(session, firstName, lastName);
        await Promise.all(
          (result.wallet.cards ?? []).map((card) =>
            cacheStorage.removeItem(`kopia.card-layout.v4.${result.session.user.id}.${card.id}`),
          ),
        );
        await apply(result, stamp);
        if (stamp === generation.current) setCardRevision((value) => value + 1);
      } catch (cause) {
        if (stamp === generation.current)
          setError(cause instanceof Error ? cause.message : "SECANDA could not update your name.");
        throw cause;
      } finally {
        if (stamp === generation.current) setIsBusy(false);
      }
    },
    [session, apply],
  );
  const unlink = useCallback(async () => {
    const active = session;
    ++generation.current;
    setSession(null);
    setOwner(null);
    setWallet(null);
    setUpdatedAt(null);
    setIsBusy(false);
    setIsPaying(false);
    setError(null);
    const results = await Promise.allSettled([
      write(async () => {
        await clearSecandaSession();
        if (active) await cacheStorage.removeItem(cacheKey(active.user.id));
      }),
      ...(active ? [revokeSecanda(active)] : []),
    ]);
    if (results.some((result) => result.status === "rejected"))
      setError(
        "Disconnected on this device. Server revocation or local cleanup could not be completed; reconnect to retry.",
      );
  }, [session, write]);
  const selectAccount = useCallback((id: string) => {
    setWallet((value) => (value ? { ...value, selectedAccountId: id } : value));
  }, []);
  const pay = useCallback(
    async (payload: string, signal?: AbortSignal, onLateReceipt?: (receipt: PaymentReceipt) => void) => {
      if (!session) throw new Error("Link SECANDA before paying.");
      const stamp = generation.current;
      setIsPaying(true);
      setError(null);
      try {
        const result = await completeSecandaPayment(session, payload, signal);
        if (stamp === generation.current) {
          setSession(result.session);
          await write(async () => {
            if (stamp === generation.current) await saveSecandaSession(result.session);
          }).catch(() => undefined);
          void readWallet(result.session, stamp).catch(() => undefined);
        }
        // The terminal status is the authoritative outcome, so the result screen
        // is shown now. A receipt that is still settling is fetched afterwards and
        // patched in; it never holds up confirmation that the payment succeeded.
        if (result.receipt.outcome === "paid" && result.receipt.amount === undefined && onLateReceipt) {
          void (async () => {
            try {
              const settled = await recoverSecandaPaymentDetail(result.session, result.receipt.paymentId, signal);
              if (stamp !== generation.current || signal?.aborted) return;
              setSession(settled.session);
              if (settled.receipt.detailAvailable) onLateReceipt(settled.receipt);
            } catch {
              /* The payment already succeeded; a missing receipt is cosmetic. */
            }
          })();
        }
        return result.receipt;
      } catch (cause) {
        if (stamp === generation.current) setError(cause instanceof Error ? cause.message : "Payment failed.");
        throw cause;
      } finally {
        if (stamp === generation.current) setIsPaying(false);
      }
    },
    [session, readWallet, write],
  );
  const value = useMemo(
    () => ({
      session,
      wallet,
      updatedAt,
      cardRevision,
      isRestoring,
      isBusy,
      isPaying,
      error,
      link,
      refresh,
      unlink,
      updateName,
      selectAccount,
      pay,
    }),
    [
      session,
      wallet,
      updatedAt,
      cardRevision,
      isRestoring,
      isBusy,
      isPaying,
      error,
      link,
      refresh,
      unlink,
      updateName,
      selectAccount,
      pay,
    ],
  );
  return <SecandaContext.Provider value={value}>{children}</SecandaContext.Provider>;
}
