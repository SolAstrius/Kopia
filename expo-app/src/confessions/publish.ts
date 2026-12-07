import { ApiError, campusNetApi } from "@/api/client";
import { sessionStorage } from "@/auth/session-storage";
import { publicationCrypto } from "./crypto";
import {
  blindPublicationRequests,
  finalizePublicationTokens,
  hashPublicationValue,
  type BlindRequest,
} from "./privacy-pass";

type Token = { value: string; pendingBody?: string };
type PublicationBook = { day: string } & (
  { requests: [BlindRequest, BlindRequest]; tokens?: never } | { requests?: never; tokens: Token[] }
);

let pendingPublication: Promise<unknown> = Promise.resolve();

export function publishConfession(owner: string, sessionToken: string, body: string) {
  const run = async () => {
    publicationCrypto();
    const account = await hashPublicationValue(owner.trim().toLowerCase());
    const publish = () => post(account, sessionToken, body);
    // Browser tabs share the same tokens. Serialize their storage updates, too.
    return typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request(`confession-publication.${account}`, publish)
      : publish();
  };
  const operation = pendingPublication.then(run);
  pendingPublication = operation.catch(() => undefined);
  return operation;
}

async function post(account: string, sessionToken: string, body: string) {
  const { data: config } = await campusNetApi.confessionPublication();
  const raw = await sessionStorage.readConfessionPublication(account);
  let book = raw ? (JSON.parse(raw) as PublicationBook) : undefined;
  const save = (next: PublicationBook) => sessionStorage.writeConfessionPublication(account, JSON.stringify(next));
  if (book?.day !== config.day) {
    book = { day: config.day, requests: await blindPublicationRequests(config) };
    // Persist the blinding factors before the server can consume the daily quota.
    await save(book);
  }

  if (book.requests) {
    const [first, second] = book.requests;
    const { data } = await campusNetApi.issueConfessionTokens(sessionToken, config.day, [
      first.request,
      second.request,
    ]);
    const tokens = (await finalizePublicationTokens(config, book.requests, data.responses)).map((value) => ({ value }));
    book = { day: config.day, tokens };
    await save(book);
  }

  const bodyHash = await hashPublicationValue(body);
  const tokens = book.tokens;
  const selected = tokens.find((token) => token.pendingBody === bodyHash) ?? tokens.find((token) => !token.pendingBody);
  if (!selected) {
    throw new ApiError(
      tokens.length
        ? "Retry the same confession to confirm the previous attempt."
        : "You’ve used today’s two posts. More are available at midnight Warsaw time.",
      409,
      "CONFESSION_QUOTA_ISSUED",
    );
  }

  // A retry after a network interruption must redeem the same token for the same text.
  selected.pendingBody = bodyHash;
  await save(book);
  try {
    const result = await campusNetApi.postConfession(selected.value, body);
    await save({ day: book.day, tokens: tokens.filter((token) => token !== selected) });
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.code === "CONFESSION_TOKEN_USED") {
      await save({ day: book.day, tokens: tokens.filter((token) => token !== selected) });
    }
    throw error;
  }
}
