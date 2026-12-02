export class CampusNetError extends Error {
  constructor(
    message: string,
    readonly status = 502,
    readonly code = "CAMPUSNET_ERROR",
  ) {
    super(message);
    this.name = "CampusNetError";
  }
}

export class InvalidCredentialsError extends CampusNetError {
  constructor(message = "CampusNet rejected the username or password.") {
    super(message, 401, "INVALID_CREDENTIALS");
    this.name = "InvalidCredentialsError";
  }
}

export class LoginThrottledError extends CampusNetError {
  constructor(readonly retryAfterSeconds: number) {
    super(
      `CampusNet sign-in is paused for ${retryAfterSeconds} seconds to protect your account from lockout.`,
      429,
      "LOGIN_THROTTLED",
    );
    this.name = "LoginThrottledError";
  }
}

export class SessionExpiredError extends CampusNetError {
  constructor(message = "The CampusNet session has expired. Please sign in again.") {
    super(message, 401, "SESSION_EXPIRED");
    this.name = "SessionExpiredError";
  }
}

export class SecandaAuthorizationExpiredError extends SessionExpiredError {
  constructor(message = "Your SECANDA authorization expired. Reconnect the wallet.") {
    super(message);
    this.name = "SecandaAuthorizationExpiredError";
  }
}

export class CampusNetPageChangedError extends CampusNetError {
  constructor(feature: string, details?: string) {
    super(
      `CampusNet did not expose the expected ${feature} page.${details ? ` ${details}` : ""}`,
      502,
      "CAMPUSNET_PAGE_CHANGED",
    );
    this.name = "CampusNetPageChangedError";
  }
}

export class CampusNetUnavailableError extends CampusNetError {
  constructor() {
    super(
      "CampusNet is temporarily unavailable. Saved data remains available; try refreshing later.",
      503,
      "CAMPUSNET_UNAVAILABLE",
    );
    this.name = "CampusNetUnavailableError";
  }
}
