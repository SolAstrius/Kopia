import { writeFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { openOperatorStore } from "./operator-store.js";

const outputPath = process.argv[2];
const rawLimit = Number(process.argv[3] ?? "10000");

if (!outputPath || !isAbsolute(outputPath)) {
  throw new Error("Pass an absolute output path. Example: npm run audit:export -- /tmp/campusplus-audit.jsonl");
}
if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100_000) {
  throw new Error("Audit export limit must be an integer between 1 and 100000.");
}

const store = openOperatorStore();
const events = [
  ...store.auditEvents(rawLimit).map((event) => ({ kind: "http" as const, occurredAt: event.occurredAt, event })),
  ...store
    .secandaPaymentEvents(rawLimit)
    .map((event) => ({ kind: "secanda-payment" as const, occurredAt: event.observedAt, event })),
  ...store
    .diagnosticReports(rawLimit)
    .map((event) => ({ kind: "app-diagnostic" as const, occurredAt: event.createdAt, event })),
]
  .sort((left, right) => left.occurredAt - right.occurredAt)
  .slice(-rawLimit);
const body = `${events.map((event) => JSON.stringify(event)).join("\n")}${events.length ? "\n" : ""}`;
writeFileSync(outputPath, body, { encoding: "utf8", mode: 0o600 });
console.log(`Exported ${events.length} encrypted-at-rest diagnostic events to ${outputPath}.`);
