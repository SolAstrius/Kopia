import { openOperatorStore } from "./operator-store.js";
import { secandaNameSnapshot, type SecandaTokens } from "./secanda-service.js";

// Read-only: reports what KOPIA has on file next to what SECANDA is reporting live right
// now, for every linked account. Makes no writes, so it is safe to run at any time to see
// whether (and where) a name has drifted before deciding whether to resync it.
const store = openOperatorStore();
const links = store.allSecandaLinks<SecandaTokens>();
console.log(`Checking ${links.length} linked SECANDA account(s) against KOPIA's recorded name.\n`);

for (const { secanda } of links) {
  const recorded = secanda.user.fullName;
  try {
    const snapshot = await secandaNameSnapshot(secanda);
    const liveProfile = [snapshot.profileFirstName, snapshot.profileLastName].filter(Boolean).join(" ");
    const matches = liveProfile.trim().toLowerCase() === recorded.trim().toLowerCase();
    const cardMatches = snapshot.personNames.some(
      (name) => name.trim().toLowerCase() === recorded.trim().toLowerCase(),
    );
    console.log(
      `${matches ? "OK  " : "DRIFT"} ${secanda.user.id}: KOPIA has "${recorded}" | SECANDA profile "${liveProfile || "(empty)"}" | card name(s) [${snapshot.personNames.join(", ")}]${cardMatches ? "" : " (card does not match either)"}`,
    );
  } catch (cause) {
    console.error(`FAILED ${secanda.user.id}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
