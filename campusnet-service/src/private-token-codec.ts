import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const MAX_AGE_MS = 7 * 24 * 60 * 60_000;

export class PrivateTokenCodec {
  /** The first key encrypts; retired keys still decode tokens issued before a rotation. */
  private readonly keys: Buffer[];

  constructor(secret: string, previousSecrets: string[] = []) {
    this.keys = [secret, ...previousSecrets].map((value) =>
      createHash("sha256").update(`kopia-private:${value}`).digest(),
    );
  }

  encode<T>(kind: "campusnet" | "secanda" | "social" | "teams", value: T): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.keys[0]!, iv);
    const body = Buffer.from(JSON.stringify({ issuedAt: Date.now(), value }));
    const encrypted = Buffer.concat([cipher.update(body), cipher.final()]);
    return [
      "kp1",
      kind,
      iv.toString("base64url"),
      encrypted.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
    ].join(".");
  }

  decode<T>(token: string, kind: "campusnet" | "secanda" | "social" | "teams"): T {
    const [version, actualKind, iv, body, tag] = token.split(".");
    if (version !== "kp1" || actualKind !== kind || !iv || !body || !tag) throw new Error("Invalid private session.");
    const ivBytes = Buffer.from(iv, "base64url"),
      bodyBytes = Buffer.from(body, "base64url"),
      tagBytes = Buffer.from(tag, "base64url");
    if (
      ivBytes.toString("base64url") !== iv ||
      bodyBytes.toString("base64url") !== body ||
      tagBytes.toString("base64url") !== tag
    )
      throw new Error("Invalid private session.");
    const decoded = JSON.parse(this.decrypt(ivBytes, bodyBytes, tagBytes)) as {
      issuedAt?: unknown;
      value?: T;
    };
    const maxAge = kind === "teams" ? 180 * 24 * 60 * 60_000 : MAX_AGE_MS;
    if (
      typeof decoded.issuedAt !== "number" ||
      decoded.issuedAt > Date.now() + 60_000 ||
      Date.now() - decoded.issuedAt > maxAge
    )
      throw new Error("Private session expired.");
    return decoded.value as T;
  }

  private decrypt(iv: Buffer, body: Buffer, tag: Buffer): string {
    for (const key of this.keys) {
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(body), decipher.final()]).toString();
      } catch {
        /* Try the next key. */
      }
    }
    throw new Error("Invalid private session.");
  }
}
