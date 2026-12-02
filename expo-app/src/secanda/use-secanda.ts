import { useContext } from "react";
import { SecandaContext } from "./session-provider";

export function useSecanda() {
  const value = useContext(SecandaContext);
  if (!value) throw new Error("useSecanda must be used inside SecandaProvider.");
  return value;
}
