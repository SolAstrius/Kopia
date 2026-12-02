import Constants from "expo-constants";
import { Platform } from "react-native";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = "API_ERROR",
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
}

function developmentHost(): string | null {
  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return null;
  try {
    return new URL(hostUri.includes("://") ? hostUri : `http://${hostUri}`).hostname;
  } catch {
    return null;
  }
}

/**
 * Host name of the configured API, for diagnostics and resolver-failure
 * messages. Returns a placeholder rather than throwing, so reporting a failure
 * can never itself fail.
 */
export function apiHostLabel(): string {
  try {
    return new URL(apiBaseUrl()).host;
  } catch {
    return "unconfigured";
  }
}

export function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_CAMPUSNET_API_URL?.replace(/\/$/u, "");
  if (!value)
    throw new ApiError("CampusNet API is not configured. Set EXPO_PUBLIC_CAMPUSNET_API_URL.", 0, "API_NOT_CONFIGURED");
  if (!__DEV__ && !value.startsWith("https://"))
    throw new ApiError("CampusNet API must use HTTPS in a release build.", 0, "API_NOT_SECURE");
  if (__DEV__ && Platform.OS !== "web") {
    const configured = new URL(value);
    if (isLoopbackHost(configured.hostname)) {
      const host = developmentHost();
      if (host && !isLoopbackHost(host)) {
        configured.hostname = host;
        return configured.toString().replace(/\/$/u, "");
      }
    }
  }
  return value;
}
