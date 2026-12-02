import { openOperatorStore } from "./operator-store.js";

const rawLimit = Number(process.argv[2] ?? "1000");

if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100_000)
  throw new Error("Limit must be an integer between 1 and 100000.");

const store = openOperatorStore();
const reports = store.diagnosticReports(rawLimit);
const reportGroups = new Map<
  string,
  {
    subjectKind: string;
    subjectId: string | null;
    platform: string | null;
    appVersion: string | null;
    kind: string;
    reason: string | null;
    count: number;
    lastSeen: number;
  }
>();
for (const report of reports) {
  const key = JSON.stringify([
    report.subjectKind,
    report.subjectId,
    report.platform,
    report.appVersion,
    report.kind,
    report.reason,
  ]);
  const group = reportGroups.get(key) ?? {
    subjectKind: report.subjectKind,
    subjectId: report.subjectId,
    platform: report.platform,
    appVersion: report.appVersion,
    kind: report.kind,
    reason: report.reason,
    count: 0,
    lastSeen: 0,
  };
  group.count += 1;
  group.lastSeen = Math.max(group.lastSeen, report.createdAt);
  reportGroups.set(key, group);
}

console.log(
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      reports: [...reportGroups.values()]
        .sort((left, right) => right.lastSeen - left.lastSeen)
        .map((group) => ({ ...group, lastSeen: new Date(group.lastSeen).toISOString() })),
    },
    null,
    2,
  ),
);
