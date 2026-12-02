import { use } from "react";
import { SessionContext } from "@/auth/session-provider";

export function useSession() {
  const value = use(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider.");
  return value;
}
