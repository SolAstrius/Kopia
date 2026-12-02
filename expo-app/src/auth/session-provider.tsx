import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, campusNetApi } from "@/api/client";
import type { CampusNetUser } from "@/api/types";
import { academicCache } from "@/cache/cache-store";
import { cacheStorage } from "@/cache/cache-storage";
import { clearSocialCache, scrubSocialCaches } from "@/cache/social-cache";
import { sessionStorage } from "@/auth/session-storage";

type SessionContextValue = {
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  isGuest: boolean;
  sessionToken: string | null;
  user: CampusNetUser | null;
  signIn: (username: string, password: string) => Promise<void>;
  continueAsGuest: () => Promise<void>;
  signOut: () => Promise<void>;
  rotateSession: (token: string) => Promise<void>;
};

export const SessionContext = createContext<SessionContextValue | null>(null);

function cachedUser(value: string | null): CampusNetUser | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<CampusNetUser>;
    return typeof parsed.displayName === "string" && parsed.displayName.trim()
      ? {
          displayName: parsed.displayName,
          username: typeof parsed.username === "string" ? parsed.username : undefined,
          userId: typeof parsed.userId === "string" ? parsed.userId : undefined,
        }
      : null;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const generation = useRef(0);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [user, setUser] = useState<CampusNetUser | null>(null);

  const rotateSession = useCallback(async (token: string) => {
    // Keep a successful API response usable even if iOS temporarily denies a
    // Keychain write while the device transitions between locked/background states.
    setSessionToken(token);
    try {
      await sessionStorage.write(token);
    } catch (error) {
      if (__DEV__) console.warn("[KOPIA] Session persistence was deferred.", error);
    }
  }, []);

  const signOut = useCallback(async () => {
    generation.current += 1;
    const activeToken = sessionToken;
    const clearingCache = user?.username ? academicCache.clear(user.username) : Promise.resolve();
    setSessionToken(null);
    setUser(null);
    setIsGuest(true);
    queryClient.clear();
    await Promise.allSettled([
      clearingCache,
      clearSocialCache(cacheStorage, user?.userId ?? user?.username),
      sessionStorage.clear(),
      sessionStorage.clearUser(),
      sessionStorage.writeGuestMode(true),
      ...(activeToken ? [campusNetApi.logout(activeToken)] : []),
    ]);
  }, [queryClient, sessionToken, user?.userId, user?.username]);

  const continueAsGuest = useCallback(async () => {
    await sessionStorage.writeGuestMode(true);
    setIsGuest(true);
  }, []);

  const signIn = useCallback(
    async (username: string, password: string) => {
      generation.current += 1;
      queryClient.clear();
      const envelope = await campusNetApi.login(username, password);
      await rotateSession(envelope.sessionToken);
      setIsGuest(false);
      const authenticatedUser = { ...envelope.data.user, username };
      await Promise.allSettled([
        sessionStorage.writeGuestMode(false),
        sessionStorage.writeUser(JSON.stringify(authenticatedUser)),
      ]);
      setUser(authenticatedUser);
    },
    [queryClient, rotateSession],
  );

  useEffect(() => {
    let active = true;
    const bootGeneration = generation.current;
    const isCurrent = () => active && generation.current === bootGeneration;
    void (async () => {
      let storedOwner: string | undefined;
      let storedSocialOwner: string | undefined;
      try {
        await Promise.allSettled([sessionStorage.clearRetiredAccountData(), scrubSocialCaches(cacheStorage)]);
        if (!isCurrent()) return;
        const [stored, savedGuest] = await Promise.all([sessionStorage.read(), sessionStorage.readGuestMode()]);
        if (!isCurrent()) return;
        // Sessions issued by older builds with local credentials must sign in again.
        if (stored?.startsWith("kp1.campusnet.")) {
          await Promise.allSettled([
            sessionStorage.clear(),
            sessionStorage.clearUser(),
            sessionStorage.writeGuestMode(false),
          ]);
          return;
        }
        if (!stored) {
          setIsGuest(savedGuest);
          return;
        }
        const savedUser = cachedUser(await sessionStorage.readUser());
        storedOwner = savedUser?.username;
        storedSocialOwner = savedUser?.userId ?? storedOwner;
        if (isCurrent()) {
          setSessionToken(stored);
          setUser(savedUser);
          // Restore local academic data before waiting for the network handshake.
          setIsBootstrapping(false);
        }
        const envelope = await campusNetApi.me(stored);
        if (!isCurrent()) return;
        await Promise.allSettled([
          sessionStorage.write(envelope.sessionToken),
          sessionStorage.writeUser(JSON.stringify(envelope.data)),
          sessionStorage.writeGuestMode(false),
        ]);
        if (!isCurrent()) return;
        setSessionToken(envelope.sessionToken);
        setIsGuest(false);
        setUser(envelope.data);
      } catch (cause) {
        if (!isCurrent()) return;
        const expired = cause instanceof ApiError && cause.status === 401;
        if (expired) {
          queryClient.clear();
          await Promise.allSettled([
            ...(storedOwner ? [academicCache.clear(storedOwner)] : []),
            clearSocialCache(cacheStorage, storedSocialOwner),
            sessionStorage.clear(),
            sessionStorage.clearUser(),
            sessionStorage.writeGuestMode(true),
          ]);
          if (isCurrent()) {
            setSessionToken(null);
            setUser(null);
            setIsGuest(true);
          }
        }
      } finally {
        if (isCurrent()) setIsBootstrapping(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [queryClient]);

  const value = useMemo<SessionContextValue>(
    () => ({
      isBootstrapping,
      isAuthenticated: Boolean(sessionToken),
      isGuest,
      sessionToken,
      user,
      signIn,
      continueAsGuest,
      signOut,
      rotateSession,
    }),
    [continueAsGuest, isBootstrapping, isGuest, rotateSession, sessionToken, signIn, signOut, user],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
