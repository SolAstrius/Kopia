export function publicationCrypto() {
  if (!globalThis.crypto?.subtle) throw new Error("Open KOPIA over HTTPS to publish.");
  return globalThis.crypto;
}
