import { useSyncExternalStore } from "react";
import { campusNetAvailability } from "./campusnet-availability";
export function useCampusNetAvailability() {
  return useSyncExternalStore(
    campusNetAvailability.subscribe,
    campusNetAvailability.snapshot,
    campusNetAvailability.snapshot,
  );
}
