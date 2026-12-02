import { openOperatorStore } from "./operator-store.js";
import { updateSecandaProfileName, type SecandaTokens } from "./secanda-service.js";

// Splits the name KOPIA has on file the same way the client does (personal-settings.tsx's
// splitSecandaName): everything but the last word is the first name, the last word is the
// last name. This only needs to round-trip through updateSecandaProfileName, which re-joins
// them with a single space, so it does not need to be exact for multi-word surnames.
function splitStoredName(value: string): [string, string] {
  const normalized = value.trim().replace(/\s+/g, " ");
  const parts = normalized.split(" ");
  return parts.length === 1 ? [parts[0] ?? "", ""] : [parts.slice(0, -1).join(" "), parts.at(-1) ?? ""];
}

const store = openOperatorStore();
const links = store.allSecandaLinks<SecandaTokens>();
console.log(`Re-asserting the KOPIA-recorded name for ${links.length} linked SECANDA account(s).`);

let fixed = 0;
let unchanged = 0;
let failed = 0;

for (const { userId, secanda } of links) {
  const [firstName, lastName] = splitStoredName(secanda.user.fullName);
  if (!firstName || !lastName) {
    console.warn(
      `Skipped ${secanda.user.id}: recorded name "${secanda.user.fullName}" has no separate first/last name.`,
    );
    continue;
  }
  try {
    const result = await updateSecandaProfileName(secanda, firstName, lastName);
    store.resyncSecandaLink(userId, result.tokens);
    if (result.tokens.user.fullName.trim().toLowerCase() === secanda.user.fullName.trim().toLowerCase()) {
      fixed += 1;
      console.log(
        `OK ${secanda.user.id}: "${secanda.user.fullName}" re-applied (${result.profile.updatedPersons} person record(s) refreshed).`,
      );
    } else {
      unchanged += 1;
      console.warn(
        `PARTIAL ${secanda.user.id}: wanted "${secanda.user.fullName}", SECANDA now reports "${result.tokens.user.fullName}".`,
      );
    }
  } catch (cause) {
    failed += 1;
    console.error(`FAILED ${secanda.user.id}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

console.log(`Done. ${fixed} confirmed, ${unchanged} partial, ${failed} failed, out of ${links.length}.`);
