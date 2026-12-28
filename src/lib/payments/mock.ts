/**
 * Mock sandbox provider — for local/test demonstration ONLY.
 *
 * It never moves real money and is refused in production by config unless
 * PAYMENTS_ALLOW_MOCK=1 is set deliberately. The mock checkout page
 * (/api/payments/mock/checkout) lets a tester approve or fail a sandbox
 * payment; completion drives the SAME service path a verified provider
 * outcome drives, so receipts, ledger state and idempotency can be proven
 * end-to-end without any merchant account.
 *
 * Webhooks to the mock adapter are HMAC-SHA256 signed with the configured
 * mock secret (header `x-mock-signature`, hex over the raw body), so the
 * webhook pipeline — signature failure, duplicates, verification — is
 * exercised exactly as with a real provider.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  CreateTransactionInput,
  CreateTransactionResult,
  NormalizedOutcome,
  ParsedWebhook,
  PaymentProviderAdapter,
  VerifyInput,
} from "./types";

export interface MockOptions {
  webhookSecret?: string | null;
  /** e.g. https://sandbox.example — used only to build the checkout URL. */
  baseUrl: string;
}

export const MOCK_FALLBACK_SECRET = "oeci-mock-sandbox-secret-change-me";

export function mockWebhookSignature(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function createMockAdapter(options: MockOptions): PaymentProviderAdapter {
  const secret = options.webhookSecret ?? MOCK_FALLBACK_SECRET;
  return {
    name: "mock",

    async createTransaction(input: CreateTransactionInput): Promise<CreateTransactionResult> {
      const url = new URL("/api/payments/mock/checkout", options.baseUrl);
      url.searchParams.set("reference", input.ourReference);
      return { checkoutUrl: url.toString(), providerReference: input.ourReference };
    },

    async verifyTransaction(input: VerifyInput): Promise<NormalizedOutcome> {
      // The mock simulator records its outcome through the completion route
      // (which calls the service directly). Verification by reference alone
      // therefore reports pending; reconciliation of a mock row is driven
      // by re-reading the stored outcome, handled by the service.
      return {
        status: "pending",
        amountPesewas: null,
        currency: null,
        providerReference: input.ourReference,
        providerTransactionId: input.providerTransactionId ?? null,
        channel: "mock",
        feePesewas: 0,
        failureCode: null,
      };
    },

    verifyWebhookSignature(rawBody: string, headers: Headers): boolean {
      const given = (headers.get("x-mock-signature") ?? "").toLowerCase();
      const expected = mockWebhookSignature(rawBody, secret);
      const a = Buffer.from(given, "utf8");
      const b = Buffer.from(expected, "utf8");
      if (a.length !== b.length) return false;
      return timingSafeEqual(a, b);
    },

    parseWebhook(rawBody: string): ParsedWebhook {
      const payload = JSON.parse(rawBody) as {
        event?: string;
        eventId?: string;
        data?: { reference?: string; id?: string };
      };
      return {
        eventId: payload.eventId ?? `${payload.event ?? "mock"}:${payload.data?.reference ?? ""}:${payload.data?.id ?? ""}`,
        eventType: payload.event ?? "mock",
        ourReference: payload.data?.reference ?? null,
        providerTransactionId: payload.data?.id ?? null,
      };
    },
  };
}
