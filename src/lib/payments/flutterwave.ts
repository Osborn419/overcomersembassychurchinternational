/**
 * Flutterwave adapter.
 *
 * Docs basis (checked 2026-12-28):
 *   • Hosted checkout: POST https://api.flutterwave.com/v3/payments returns
 *     data.link. Ghana Mobile Money is selected through payment_options —
 *     the exact string must be confirmed with the account manager at
 *     enablement, so it is overridable via FLUTTERWAVE_PAYMENT_OPTIONS
 *     (default "card,mobilemoneyghana").
 *   • Verify: GET /v3/transactions/{transaction_id}/verify. The transaction
 *     id arrives on the redirect (?transaction_id=) and in webhooks
 *     (data.id); tx_ref is our reference and must match.
 *   • Webhooks (v3): the `verif-hash` header carries the shared secret hash
 *     itself — compare constant-time and NEVER trust the body: always
 *     re-verify through the API above.
 *
 * Amounts leave OECI as cedis numbers on this adapter only (pesewas ÷ 100,
 * exact for two-decimal values within safe-integer range); everything the
 * service stores stays in integer pesewas.
 */
import { timingSafeEqual } from "node:crypto";
import {
  defaultFetch,
  type CreateTransactionInput,
  type CreateTransactionResult,
  type FetchLike,
  type NormalizedOutcome,
  type ParsedWebhook,
  type PaymentProviderAdapter,
  type VerifyInput,
} from "./types";

export interface FlutterwaveOptions {
  secretKey: string;
  webhookSecret: string;
  paymentOptions?: string | null;
  fetchImpl?: FetchLike;
}

const BASE = "https://api.flutterwave.com/v3";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function createFlutterwaveAdapter(options: FlutterwaveOptions): PaymentProviderAdapter {
  const fetchImpl = options.fetchImpl ?? defaultFetch;

  async function api(path: string, init?: { method?: string; body?: unknown }) {
    const response = await fetchImpl(`${BASE}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        authorization: `Bearer ${options.secretKey}`,
        "content-type": "application/json",
      },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
    return response.json();
  }

  return {
    name: "flutterwave",

    async createTransaction(input: CreateTransactionInput): Promise<CreateTransactionResult> {
      const payload = await api("/payments", {
        method: "POST",
        body: {
          tx_ref: input.ourReference,
          amount: input.amountPesewas / 100,
          currency: input.currency,
          redirect_url: input.callbackUrl,
          payment_options: options.paymentOptions ?? "card,mobilemoneyghana",
          ...(input.donorEmail ? { customer: { email: input.donorEmail, name: input.donorName ?? undefined, phone_number: input.donorPhone ?? undefined } } : {}),
          meta: { category: input.category, giving_reference: input.ourReference },
          customizations: { title: "Overcomers Embassy Church International", description: `Giving — ${input.category}` },
        },
      });
      const data = (payload as { data?: { link?: string } })?.data;
      if (!data?.link) throw new Error("Flutterwave did not return a checkout URL.");
      return { checkoutUrl: data.link, providerReference: input.ourReference };
    },

    async verifyTransaction(input: VerifyInput): Promise<NormalizedOutcome> {
      if (!input.providerTransactionId) {
        // Without the provider's transaction id we cannot verify. Report
        // pending rather than guessing — the webhook path supplies the id.
        return {
          status: "pending",
          amountPesewas: null,
          currency: null,
          providerReference: input.ourReference,
          providerTransactionId: null,
          channel: null,
          feePesewas: null,
          failureCode: null,
        };
      }
      const payload = await api(`/transactions/${encodeURIComponent(input.providerTransactionId)}/verify`);
      const data = (payload as { data?: Record<string, unknown> })?.data ?? {};
      const rawStatus = String(data.status ?? "");
      const status =
        rawStatus === "successful" || rawStatus === "succeeded"
          ? "succeeded"
          : rawStatus === "failed"
            ? "failed"
            : rawStatus === "cancelled" || rawStatus === "canceled"
              ? "cancelled"
              : "pending";
      const amountCedis = typeof data.amount === "number" ? data.amount : null;
      const feeCedis = typeof data.app_fee === "number" ? data.app_fee : null;
      return {
        status: status as NormalizedOutcome["status"],
        amountPesewas: amountCedis === null ? null : Math.round(amountCedis * 100),
        currency: typeof data.currency === "string" ? data.currency : null,
        providerReference: typeof data.tx_ref === "string" ? data.tx_ref : input.ourReference,
        providerTransactionId: String(data.id ?? input.providerTransactionId),
        channel: typeof data.payment_type === "string" ? data.payment_type : null,
        feePesewas: feeCedis === null ? null : Math.round(feeCedis * 100),
        failureCode: status === "failed" ? String(data.processor_response ?? "failed") : null,
      };
    },

    verifyWebhookSignature(_rawBody: string, headers: Headers): boolean {
      const given = headers.get("verif-hash");
      if (!given || !options.webhookSecret) return false;
      return safeEqual(given, options.webhookSecret);
    },

    parseWebhook(rawBody: string): ParsedWebhook {
      const payload = JSON.parse(rawBody) as {
        event?: string;
        type?: string;
        id?: number | string;
        data?: { tx_ref?: string; id?: number | string; status?: string };
      };
      const eventType = payload.event ?? payload.type ?? "unknown";
      const txId = payload.data?.id ?? "";
      return {
        // v3 has no top-level event id; the charge id + status is stable
        // per delivery topic, and retries of the same event carry it too.
        eventId: `${eventType}:${txId}:${payload.data?.status ?? ""}`,
        eventType,
        ourReference: payload.data?.tx_ref ?? null,
        providerTransactionId: txId === "" ? null : String(txId),
      };
    },
  };
}
