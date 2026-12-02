import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads a secret from the environment variable `name`, otherwise from the file
 * named by `${name}_FILE`, otherwise from the systemd credential `name`
 * (`LoadCredential=` or `LoadCredentialEncrypted=`). Keeping the key in a
 * credential or file instead of the environment file means a copy of the
 * database and its configuration is not enough to read the encrypted data.
 */
export function readSecret(name: string): string | undefined {
  const direct = process.env[name];
  if (direct) return direct;
  const explicitFile = process.env[`${name}_FILE`]?.trim();
  const credentials = process.env.CREDENTIALS_DIRECTORY?.trim();
  const file = explicitFile || (credentials ? join(credentials, name) : undefined);
  if (!file) return undefined;
  try {
    return readFileSync(file, "utf8").replace(/\r?\n$/u, "") || undefined;
  } catch (error) {
    if (explicitFile) throw error;
    return undefined;
  }
}

export type SessionSecrets = {
  /** Encrypts everything written from now on. */
  current: string;
  /** Retired keys, accepted only for reading while a rotation is in progress. */
  previous: string[];
};

export function sessionSecrets(): SessionSecrets {
  const current = readSecret("CAMPUSNET_SESSION_SECRET");
  if (!current) throw new Error("CAMPUSNET_SESSION_SECRET is required. See .env.example.");
  if (current.trim() === "replace-with-at-least-32-random-characters") {
    throw new Error(
      "Replace the example session secret with a random key. See the key rotation instructions for existing databases.",
    );
  }
  const previous = (readSecret("CAMPUSNET_SESSION_SECRET_PREVIOUS") ?? "")
    .split(/\r?\n/u)
    .filter((value) => value && value !== current);
  return { current, previous };
}
