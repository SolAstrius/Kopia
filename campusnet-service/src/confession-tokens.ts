import { createHash, createHmac } from "node:crypto";
import { publicVerif, Token } from "@cloudflare/privacypass-ts";
import type { AppStore } from "./app-store.js";
import { CampusNetError } from "./errors.js";

const { BLIND_RSA, BlindRSAMode, Issuer, Origin, TokenRequest, getPublicKeyBytes } = publicVerif;
const mode = BlindRSAMode.PSS;
const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Warsaw",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const requestSize = 2 + 1 + BLIND_RSA.Nk;
const tokenSize = 2 + 32 + 32 + BLIND_RSA.Nid + BLIND_RSA.Nk;
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest();
const encode = (value: Uint8Array) => Buffer.from(value).toString("base64url");

function decode(value: string, length: number): Buffer {
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length !== length || encode(bytes) !== value) {
    throw invalidToken();
  }
  return bytes;
}

function invalidToken(): CampusNetError {
  return new CampusNetError("Invalid Confessions publication token.", 400, "INVALID_CONFESSION_TOKEN");
}

function quotaUsed(): CampusNetError {
  return new CampusNetError("Today's two publication tokens have already been issued.", 409, "CONFESSION_QUOTA_ISSUED");
}

// Confessions shares one issuer and challenge per Warsaw calendar day. Separate keys
// prevent clients from saving today's blinded signatures for a later day.
export class ConfessionTokens {
  private daily?: { day: string; keys: ReturnType<ConfessionTokens["dailyKeys"]> };
  private readonly origin: InstanceType<typeof Origin>;

  constructor(
    private readonly store: AppStore,
    private readonly issuerName: string,
    private readonly now = () => new Date(),
  ) {
    this.origin = new Origin(mode, [issuerName]);
  }

  async config() {
    const { day, challenge, publicKey } = await this.current();
    return { day, challenge: encode(challenge), issuerKey: encode(publicKey), quota: 2 };
  }

  async issue(username: string, day: string, blinded: [string, string]): Promise<string[]> {
    if (day !== this.day()) throw invalidToken();
    const requests = [decode(blinded[0], requestSize), decode(blinded[1], requestSize)] as const;
    if (requests[0].equals(requests[1])) throw invalidToken();
    const requestHash = sha256(Buffer.concat(requests)).toString("hex");
    const accountKey = createHmac("sha256", this.store.serverKey("confession-quota"))
      .update(day)
      .update("\0")
      .update(username.trim().toLowerCase())
      .digest("hex");
    const prior = this.store.confessionIssuance(day, accountKey);
    if (prior) return this.issuedResponse(prior, requestHash);
    const { issuer, day: keyDay, keyId } = await this.current();
    if (
      keyDay !== day ||
      requests.some((bytes) => bytes.readUInt16BE() !== BLIND_RSA.value || bytes[2] !== keyId.at(-1))
    )
      throw invalidToken();
    let responses: string[];
    try {
      responses = await Promise.all(
        requests.map(async (bytes) =>
          encode((await issuer.issue(TokenRequest.deserialize(BLIND_RSA, Uint8Array.from(bytes)))).serialize()),
        ),
      );
    } catch {
      throw invalidToken();
    }
    if (day !== this.day()) throw invalidToken();
    this.store.saveConfessionIssuance(day, accountKey, requestHash, JSON.stringify(responses));
    return this.issuedResponse(this.store.confessionIssuance(day, accountKey)!, requestHash);
  }

  async redeem(serialized: string, body: string) {
    const bytes = decode(serialized, tokenSize);
    if (bytes.readUInt16BE() !== BLIND_RSA.value) throw invalidToken();
    const token = Token.deserialize(BLIND_RSA, Uint8Array.from(bytes));
    const { issuer, keyId, challenge, day } = await this.current();
    if (
      !keyId.equals(token.authInput.tokenKeyId) ||
      !sha256(challenge).equals(token.authInput.challengeDigest) ||
      !(await this.origin.verify(token, issuer.publicKey)) ||
      day !== this.day()
    ) {
      throw invalidToken();
    }
    return this.store.redeemConfession(day, sha256(token.authInput.serialize()).toString("hex"), body);
  }

  private day(): string {
    return calendar.format(this.now());
  }

  private issuedResponse(prior: { request_hash: string; response: string }, requestHash: string): string[] {
    if (prior.request_hash !== requestHash) throw quotaUsed();
    return JSON.parse(prior.response) as string[];
  }

  private current() {
    const day = this.day();
    if (this.daily?.day !== day) {
      const next = { day, keys: this.dailyKeys(day) };
      this.daily = next;
      next.keys.catch(() => {
        if (this.daily === next) this.daily = undefined;
      });
    }
    return this.daily.keys;
  }

  private async dailyKeys(day: string) {
    const name = `confession-issuer:${day}`;
    let saved = this.store.readServerSecret(name);
    if (!saved) {
      const generated = await Issuer.generateKey(mode, { modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) });
      const pkcs8 = await crypto.subtle.exportKey("pkcs8", generated.privateKey);
      const spki = await crypto.subtle.exportKey("spki", generated.publicKey);
      if (day !== this.day()) throw invalidToken();
      saved = this.store.saveServerSecret(
        name,
        JSON.stringify([encode(new Uint8Array(pkcs8)), encode(new Uint8Array(spki))]),
      );
    }
    const [pkcs8, spki] = JSON.parse(saved) as [string, string];
    const [privateKey, publicKey] = await Promise.all([
      crypto.subtle.importKey("pkcs8", Buffer.from(pkcs8, "base64url"), BLIND_RSA.rsaParams, true, ["sign"]),
      crypto.subtle.importKey("spki", Buffer.from(spki, "base64url"), BLIND_RSA.rsaParams, true, ["verify"]),
    ]);
    if (day === this.day()) this.store.pruneConfessionTokens(day);
    const issuer = new Issuer(mode, this.issuerName, privateKey, publicKey);
    const challenge = this.origin
      .createTokenChallenge(this.issuerName, sha256(`kopia-confessions-v1:${day}`))
      .serialize();
    return {
      issuer,
      day,
      challenge,
      publicKey: await getPublicKeyBytes(publicKey),
      keyId: Buffer.from(await issuer.tokenKeyID()),
    };
  }
}
