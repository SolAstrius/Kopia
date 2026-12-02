import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { campusNetApi } from "@/api/client";
import { useSession } from "@/auth/use-session";
import { cacheStorage } from "@/cache/cache-storage";
import { useSecanda } from "@/secanda/use-secanda";

export type Profile = {
  chosenName: string;
  email?: string;
  emailVerified?: boolean;
  photoUri?: string;
  officialName?: "legal" | "chosen";
  hideBalance?: boolean;
  confirmPayments?: boolean;
  instantPayments?: boolean;
};
const empty: Profile = { chosenName: "" };
type ProfileContextValue = {
  profile: Profile;
  ready: boolean;
  displayName: string;
  save: (value: Profile) => Promise<void>;
};
const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { user, sessionToken } = useSession();
  const { session } = useSecanda();
  const owner = user?.userId
    ? `account:${user.userId}`
    : user?.username
      ? `campusnet:${user.username}`
      : session
        ? `secanda:${session.user.id}`
        : null;
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  const serverChosen = useRef("");
  const [stored, setStored] = useState<{ owner: string | null; value: Profile }>({ owner: null, value: empty });
  const [readyOwner, setReadyOwner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!owner) {
      setReadyOwner(null);
      return;
    }
    serverChosen.current = "";
    void (async () => {
      let value = empty;
      try {
        let raw = await cacheStorage.getItem(`campusplus.profile.v1.${owner}`);
        if (!raw && user?.userId && user.username)
          raw = await cacheStorage.getItem(`campusplus.profile.v1.campusnet:${user.username}`);
        const parsed = JSON.parse(raw ?? "null");
        if (typeof parsed?.chosenName === "string")
          value = {
            chosenName: parsed.chosenName,
            email: typeof parsed.email === "string" ? parsed.email : undefined,
            emailVerified: parsed.emailVerified === true,
            photoUri: typeof parsed.photoUri === "string" ? parsed.photoUri : undefined,
            officialName:
              parsed.officialName === "legal" || parsed.officialName === "chosen" ? parsed.officialName : undefined,
            hideBalance: parsed.hideBalance === true,
            confirmPayments: parsed.confirmPayments !== false,
            instantPayments: parsed.instantPayments !== false,
          };
      } catch {
        /* reset invalid local data */
      }
      if (sessionToken) {
        try {
          const remote = (await campusNetApi.profile(sessionToken)).data;
          serverChosen.current = remote.chosenName;
          value = {
            ...value,
            chosenName: remote.chosenName,
            email: remote.email ?? value.email,
            emailVerified: remote.emailVerified,
          };
        } catch {
          /* Offline settings remain available. */
        }
      }
      if (!active) return;
      setStored({ owner, value });
      setReadyOwner(owner);
    })();
    return () => {
      active = false;
    };
  }, [owner, sessionToken, user?.userId, user?.username]);

  const profile = stored.owner === owner ? stored.value : empty;
  const persist = async (value: Profile) => {
    if (!owner) return;
    await cacheStorage.setItem(`campusplus.profile.v1.${owner}`, JSON.stringify(value));
    if (currentOwner.current === owner) setStored({ owner, value });
  };
  const save = async (value: Profile) => {
    if (!owner) return;
    const normalized = {
      ...value,
      chosenName: value.chosenName.trim().slice(0, 100),
      email: value.email?.trim().toLowerCase().slice(0, 254) || undefined,
    };
    if (sessionToken && normalized.chosenName !== serverChosen.current) {
      const remote = (await campusNetApi.updateProfile(sessionToken, normalized.chosenName)).data;
      serverChosen.current = remote.chosenName;
      normalized.chosenName = remote.chosenName;
    }
    await persist(normalized);
  };
  const ready = !owner || readyOwner === owner;
  const displayName = !ready
    ? "Your profile"
    : profile.chosenName || user?.displayName || session?.user.fullName || user?.username || "Guest";
  return <ProfileContext.Provider value={{ profile, displayName, ready, save }}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  const context = useContext(ProfileContext);
  if (!context) throw new Error("ProfileProvider missing");
  return context;
}
