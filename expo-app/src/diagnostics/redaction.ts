export function redactDiagnosticText(value: string): string {
  return value
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9+/=._~-]+/giu, "Bearer [redacted]")
    .replace(/kp1\.(?:campusnet|secanda)\.[A-Za-z0-9._~-]+/giu, "[private-session]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "[email]")
    .replace(
      /((?:password|passcode|secret|credential|cookie|authorization|qr(?:payload)?|payload|(?:access|refresh|session)[_-]?token)\s*["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&}]+)/giu,
      "$1[redacted]",
    )
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+@/giu, "$1[redacted]@")
    .slice(0, 2_000);
}

function isSensitiveKey(key: string): boolean {
  return /(?:password|passcode|secret|token|authorization|cookie|credential|qr|payload)/iu.test(key);
}

export function redactDiagnosticMeta(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[truncated]";
  if (typeof value === "string") return redactDiagnosticText(value).slice(0, 500);
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redactDiagnosticMeta(item, depth + 1));
  if (typeof value === "object" && value) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 30)
        .map(([key, item]) => [key, isSensitiveKey(key) ? "[redacted]" : redactDiagnosticMeta(item, depth + 1)]),
    );
  }
  return redactDiagnosticText(String(value)).slice(0, 200);
}
