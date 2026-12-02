import type { DiscoveryDocument } from "expo-auth-session";

export const SECANDA = {
  affiliationId: 213,
  clientId: "app.secanda.constructor",
  redirectUri: "constructors://",
  scopes: [
    "openid",
    "profile",
    "api.user.management",
    "api.user.accounts",
    "api.user.financial.operations",
    "offline_access",
  ],
  platformBaseUrl: "https://platform.secanda.app",
  paymentBaseUrl: "https://customer.pay.api.secanda.app",
} as const;

export const SECANDA_DISCOVERY: DiscoveryDocument = {
  authorizationEndpoint: "https://id.secanda.app/connect/authorize",
  tokenEndpoint: "https://id.secanda.app/connect/token",
  revocationEndpoint: "https://id.secanda.app/connect/revocation",
  userInfoEndpoint: "https://id.secanda.app/connect/userinfo",
};
