import { createHash } from "node:crypto";
import type { AppStore } from "./app-store.js";
import { ApnsSender } from "./push-service.js";
import { changedExams, examState } from "./exam-changes.js";
import { resumeOrReloginCampusNet } from "./campusnet-session.js";
import { InvalidCredentialsError, SessionExpiredError } from "./errors.js";
import type { KeyedSerialQueue } from "./keyed-serial-queue.js";
import { newAuditContext, setAuditSubject, withAuditContext } from "./audit.js";
export const campusSessionKey = (token: string) => createHash("sha256").update(token).digest("hex");
export function startBackgroundJobs(
  store: AppStore,
  queue: KeyedSerialQueue,
  refreshWallet: (userId: string) => Promise<unknown>,
  sender: ApnsSender,
) {
  let running = false,
    lastWalletCheck = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const item of store.dueExamSessions()) {
        await queue.run(item.hash, () =>
          withAuditContext(newAuditContext(), async () => {
            const session = store.sessionByHash(item.hash);
            if (!session) return;
            setAuditSubject({ kind: "campusnet", id: session.username });
            try {
              const writer = {
                updateCampusNet: (hash: string, payload: Parameters<AppStore["updateCampusNetByHash"]>[1]) =>
                  store.updateCampusNetByHash(hash, payload),
              };
              const client = await resumeOrReloginCampusNet(session, writer);
              const data = await client.results();
              store.updateCampusNetByHash(item.hash, client.sessionPayload());
              const previous = store.examMonitor(item.userId).state;
              const next = examState(data);
              store.saveExamCheck(item.userId, { ...previous, ...next }, changedExams(previous, next));
            } catch (error) {
              store.failExamCheck(
                item.userId,
                error instanceof InvalidCredentialsError || error instanceof SessionExpiredError,
              );
              console.warn("Background exam check failed; retry scheduled.");
            }
          }),
        );
      }
      if (Date.now() - lastWalletCheck >= 600_000) {
        lastWalletCheck = Date.now();
        for (const id of store.walletUsers()) {
          try {
            await refreshWallet(id);
          } catch {
            console.warn("Background SECANDA renewal deferred.");
          }
        }
      }
      if (sender.ready)
        for (const message of store.pendingPush()) {
          const outcome = await sender.send(message);
          if (outcome === "sent") store.finishPush(message.id);
          else if (outcome === "invalid") store.dropPushDevice(message.deviceId);
          else store.retryPush(message.id, message.attempts);
        }
    } finally {
      running = false;
    }
  };
  const run = () => {
    void tick().catch(() => console.error("Background worker failed; retry scheduled."));
  };
  const interval = setInterval(run, 30_000);
  interval.unref();
  const initial = setTimeout(run, 5_000);
  initial.unref();
  return () => {
    clearInterval(interval);
    clearTimeout(initial);
  };
}
