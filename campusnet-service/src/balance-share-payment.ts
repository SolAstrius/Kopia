import type { AppStore } from "./app-store.js";
import { CampusNetError } from "./errors.js";
import { payWithSecanda, type PaymentProgress, type PaymentReceipt, type SecandaTokens } from "./secanda-service.js";

type OwnerSession = { tokenHash: string; secanda: SecandaTokens };

type BalanceShareStore = Pick<
  AppStore,
  | "beginBalanceShareUse"
  | "attachBalanceSharePayment"
  | "finishBalanceShareUse"
  | "recordSecandaPayment"
  | "updateWalletSessionByHash"
>;

type PayWithSecanda = (
  tokens: SecandaTokens,
  qrPayload: string,
  onProgress?: (progress: PaymentProgress) => void,
  signal?: AbortSignal,
) => Promise<{ tokens: SecandaTokens; receipt: PaymentReceipt }>;

/**
 * Execute a recipient's terminal operation against the grant owner's SECANDA
 * identity. The grant claim and its payment-attempt row are committed before
 * upstream I/O; every observed lifecycle state is appended while the payment
 * runs. A failed one-use payment is returned to active by AppStore.
 */
export async function executeBalanceSharePayment(
  store: BalanceShareStore,
  grantId: string,
  recipientId: string,
  qrPayload: string,
  freshOwnerSession: (ownerId: string) => Promise<OwnerSession>,
  pay: PayWithSecanda = payWithSecanda,
  signal?: AbortSignal,
): Promise<PaymentReceipt> {
  const use = store.beginBalanceShareUse(grantId, recipientId);
  let paymentId: string | undefined;
  let lastStatus: PaymentProgress["status"] | undefined;
  try {
    const ownerSession = await freshOwnerSession(use.grant.ownerId);
    const result = await pay(
      ownerSession.secanda,
      qrPayload,
      (progress) => {
        paymentId = progress.paymentId;
        lastStatus = progress.status;
        store.attachBalanceSharePayment(use.id, progress.paymentId);
        store.recordSecandaPayment(use.grant.ownerId, progress);
      },
      signal,
    );
    store.updateWalletSessionByHash(ownerSession.tokenHash, result.tokens);
    store.finishBalanceShareUse(use.id, result.receipt.outcome, result.receipt.paymentId, result.receipt);
    return result.receipt;
  } catch (error) {
    const terminalFailure = lastStatus === "rejected" || lastStatus === "expired" || lastStatus === "aborted";
    const outcome = paymentId && !terminalFailure ? "uncertain" : "failed";
    store.finishBalanceShareUse(
      use.id,
      outcome,
      paymentId,
      undefined,
      error instanceof Error ? error.message : "Shared payment failed.",
    );
    if (outcome === "uncertain") {
      throw new CampusNetError(
        "SECANDA accepted the terminal operation, but KOPIA could not confirm the result. Do not retry this purchase; ask the balance owner to check their activity.",
        409,
        "SHARED_PAYMENT_RESULT_UNKNOWN",
      );
    }
    throw error;
  }
}
