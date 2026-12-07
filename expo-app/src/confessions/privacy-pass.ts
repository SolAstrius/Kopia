import { AuthenticatorInput, Token, TokenChallenge, publicVerif } from "@cloudflare/privacypass-ts";
import { base64url } from "rfc4648";

const { BLIND_RSA, BlindRSAMode, TokenRequest, TokenResponse, convertRSASSAPSSToEnc } = publicVerif;
const suite = BLIND_RSA.suite[BlindRSAMode.PSS]();
const encode = (bytes: Uint8Array) => base64url.stringify(bytes, { pad: false });
const decode = (value: string) => Uint8Array.from(base64url.parse(value, { loose: true }));

export type PublicationConfig = { day: string; challenge: string; issuerKey: string; quota: number };
export type BlindRequest = { request: string; input: string; inverse: string };

export function hashPublicationValue(value: string) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then((hash) => encode(new Uint8Array(hash)));
}

function issuerKey(config: PublicationConfig) {
  return crypto.subtle.importKey(
    "spki",
    Uint8Array.from(convertRSASSAPSSToEnc(decode(config.issuerKey))),
    BLIND_RSA.rsaParams,
    true,
    ["verify"],
  );
}

export async function blindPublicationRequests(config: PublicationConfig): Promise<[BlindRequest, BlindRequest]> {
  const challenge = decode(config.challenge);
  if (config.quota !== 2 || TokenChallenge.deserialize(challenge).tokenType !== BLIND_RSA.value) {
    throw new Error("KOPIA returned an unsupported publication configuration.");
  }
  const [key, challengeHash, keyHash] = await Promise.all([
    issuerKey(config),
    crypto.subtle.digest("SHA-256", challenge),
    crypto.subtle.digest("SHA-256", decode(config.issuerKey)),
  ]);
  const keyId = new Uint8Array(keyHash);
  const challengeDigest = new Uint8Array(challengeHash);
  const blind = async () => {
    const input = new AuthenticatorInput(
      BLIND_RSA,
      BLIND_RSA.value,
      crypto.getRandomValues(new Uint8Array(32)),
      challengeDigest,
      keyId,
    ).serialize();
    const { blindedMsg, inv } = await suite.blind(key, input);
    const request = new TokenRequest(keyId[keyId.length - 1]!, blindedMsg, BLIND_RSA);
    return { request: encode(request.serialize()), input: encode(input), inverse: encode(inv) };
  };
  return Promise.all([blind(), blind()]);
}

export async function finalizePublicationTokens(
  config: PublicationConfig,
  requests: [BlindRequest, BlindRequest],
  signatures: [string, string],
) {
  const key = await issuerKey(config);
  return Promise.all(
    requests.map(async ({ input, inverse }, index) => {
      const bytes = decode(input);
      const auth = AuthenticatorInput.deserialize(BLIND_RSA, bytes, { bytesRead: 0 });
      const signature = TokenResponse.deserialize(decode(signatures[index]!));
      const unblinded = await suite.finalize(key, bytes, signature.blindSig, decode(inverse));
      return encode(new Token(BLIND_RSA, auth, unblinded).serialize());
    }),
  );
}
