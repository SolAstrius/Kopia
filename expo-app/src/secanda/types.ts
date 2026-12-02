export type SecandaUser = {
  id: string;
  fullName: string;
  email: string;
};

export type SecandaSession = {
  sessionToken: string;
  user: SecandaUser;
};

export type WalletAccount = {
  id: string;
  remoteAccountId: number;
  affiliationName: string;
  personName?: string;
  personType?: string;
  balance: number;
  currency: string;
  status?: string;
  hidesBalance: boolean;
  activities: WalletActivity[];
};

export type WalletActivity = {
  id: string;
  title: string;
  amount: number;
  date: number;
  category?: string;
};

export type CampusCard = {
  id: string;
  number: string;
  matriculationNumber?: string;
  status?: string;
  type?: string;
  affiliation: string;
  personName?: string;
  validUntil?: string;
  libraryId?: string;
};

export type WalletSnapshot = {
  cards?: CampusCard[];
  accounts: WalletAccount[];
  selectedAccountId?: string;
};

export type PaymentReceipt = {
  paymentId: string;
  reference: string;
  merchant: string;
  amount?: number;
  currency: string;
  detailAvailable: boolean;
  outcome: "paid" | "completed";
  paidAt: number;
};

export type WalletFriend = {
  id: string;
  fullName: string;
  emailHint: string;
  email?: string;
  connected?: boolean;
};

export type DelegatedPaymentRequest = {
  id: string;
  requesterId: string;
  requesterName: string;
  payerId: string;
  payerName: string;
  /**
   * `uncertain` means SECANDA accepted the operation but the result could not
   * be confirmed. The payer may already have been charged, so this must never
   * be presented as a failure the requester can simply retry.
   */
  status: "pending" | "processing" | "paid" | "completed" | "rejected" | "expired" | "failed" | "uncertain";
  receipt?: PaymentReceipt;
  createdAt: string;
  expiresAt: string;
};

export type BalanceShareMode = "once" | "day" | "week" | "month";

export type BalanceShareGrant = {
  id: string;
  ownerId: string;
  ownerName: string;
  recipientId: string;
  recipientName: string;
  mode: BalanceShareMode;
  status: "active" | "processing" | "uncertain" | "consumed" | "revoked" | "expired";
  usedCount: number;
  createdAt: string;
  expiresAt: string;
};

export function isSecandaSession(value: unknown): value is SecandaSession {
  if (typeof value !== "object" || value === null) return false;
  const session = value as Partial<SecandaSession>;
  return (
    typeof session.sessionToken === "string" &&
    session.sessionToken.length >= 32 &&
    typeof session.user === "object" &&
    session.user !== null &&
    typeof session.user.id === "string" &&
    typeof session.user.fullName === "string" &&
    typeof session.user.email === "string"
  );
}

export type CampusCardImage = { uri: string; width: number; height: number; updatedAt: number };
export type CampusCardLayout = { front?: CampusCardImage; back?: CampusCardImage; logo?: CampusCardImage };

export type CardValidation = {
  valid: boolean;
  status: "active" | "expired" | "notYetValid" | "needsActivation" | "inactive";
  checkedAt: number;
  validUntil?: string;
};
