import { getRandomValues, subtle } from "react-native-quick-crypto";

export function publicationCrypto() {
  if (!globalThis.crypto?.subtle) {
    // Privacy Pass uses the standard Web Crypto interface for its RSA operations.
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: { ...globalThis.crypto, getRandomValues, subtle },
    });
  }
  return globalThis.crypto;
}
