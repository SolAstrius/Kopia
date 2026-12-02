import { Platform } from "react-native";
import type { WidgetData } from "@/widgets/types";

// expo-file-system's `Paths.document` is unavailable on web, including during
// static export SSR, so the File handle is created lazily and only on native.
let stateFile: import("expo-file-system").File | null = null;

function getStateFile(): import("expo-file-system").File | null {
  if (Platform.OS === "web") return null;
  if (!stateFile) {
    const { File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
    stateFile = new File(Paths.document, "widget-data.v1.json");
  }
  return stateFile;
}

export function readWidgetData(): WidgetData {
  const file = getStateFile();
  if (!file) return {};
  try {
    if (!file.exists) return {};
    return JSON.parse(file.textSync()) as WidgetData;
  } catch {
    return {};
  }
}

export function writeWidgetData(patch: WidgetData): WidgetData {
  const merged = { ...readWidgetData(), ...patch };
  const file = getStateFile();
  if (!file) return merged;
  if (!file.exists) file.create();
  file.write(JSON.stringify(merged));
  return merged;
}

export function clearWidgetData(keys: Array<keyof WidgetData>): WidgetData {
  const current = readWidgetData();
  for (const key of keys) delete current[key];
  const file = getStateFile();
  if (!file) return current;
  if (!file.exists) file.create();
  file.write(JSON.stringify(current));
  return current;
}
