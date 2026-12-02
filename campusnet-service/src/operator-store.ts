import { AppStore } from "./app-store.js";
import { sessionSecrets } from "./secrets.js";

/** Opens the production database for the operator scripts, with the same keys as the server. */
export function openOperatorStore(): AppStore {
  const databasePath = process.env.CAMPUSPLUS_DATABASE_PATH;
  if (!databasePath) throw new Error("CAMPUSPLUS_DATABASE_PATH and CAMPUSNET_SESSION_SECRET are required.");
  const { current, previous } = sessionSecrets();
  return new AppStore(databasePath, current, previous);
}
