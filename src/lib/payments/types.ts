/**
 * Provider-independent payment contract.
 *
 * Every adapter (Paystack, Flutterwave, the local mock sandbox) implements
 * this one interface. The rest of OECI — the giving ledger, receipts,
 * reconciliation, admin screens — only ever sees `NormalizedOutcome`, so
 * changing provider later is one new adapter file, not a rewrite.
 *
 * Money rules enforced by the service layer, never by an adapter:
 *   • amounts are integer pesewas (GHS subunits) end to end;
 *   • a webhook is a trigger to re-verify with the provider API, never proof;
 *   • a receipt exists only after server-side verification matches the
 *     amount, currency and reference OECI created.
 */

export type NormalizedStatus =
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired"
  | "pending"
  | "processing"
  | "refunded"
  | "partially_refunded";

export interface NormalizedOutcome {
  status: NormalizedStatus;
  /** Integer pesewas, when the provider reports an amount. */
  amountPesewas: number | null;
  currency: string | null;
  providerReference: string | null;
  providerTransactionId: string | null;
  channel: string | null;
  feePesewas: number | null;
  failureCode: string | null;
}

export interface CreateTransactionInput {
  /** OECI's own unguessable reference — also the idempotency key. */
  ourReference: string;
  amountPesewas: number;
  currency: string;
  category: string;
  donorName: string | null;
  donorEmail: string | null;
  donorPhone: string | null;
  /** Absolute URL the donor returns to after hosted checkout. */
  callbackUrl: string;
  /** Absolute URL for provider-to-server notifications. */
  webhookUrl: string;
}

export interface CreateTransactionResult {
  /** Hosted URL remains for provider adapters that require a redirect. */
  checkoutUrl: string;
  providerReference: string | null;
  /** Paystack Popup V2 access code; the browser uses it without leaving OECI. */
  accessCode?: string | null;
  checkoutMode?: "popup" | "redirect";
}

export interface VerifyInput {
  ourReference: string;
  providerReference?: string | null;
  providerTransactionId?: string | null;
}

export interface ParsedWebhook {
  /** Stable per provider event; used for duplicate suppression. */
  eventId: string;
  eventType: string;
  ourReference: string | null;
  providerTransactionId: string | null;
}

export interface PaymentProviderAdapter {
  readonly name: "paystack" | "flutterwave" | "mock";
  createTransaction(input: CreateTransactionInput): Promise<CreateTransactionResult>;
  verifyTransaction(input: VerifyInput): Promise<NormalizedOutcome>;
  /** Constant-time signature check over the RAW request body. */
  verifyWebhookSignature(rawBody: string, headers: Headers): boolean;
  parseWebhook(rawBody: string): ParsedWebhook;
}

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export const defaultFetch: FetchLike = (url, init) => fetch(url, init);
