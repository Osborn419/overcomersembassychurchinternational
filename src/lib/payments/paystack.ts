/**
 * Paystack adapter (preferred candidate in docs/reviews/giving — decision X12
 * is still the church's to confirm; nothing here enables live checkout).
 *
 * Docs basis (checked 2026-12-28):
 *   • Initialize: POST https://api.paystack.co/transaction/initialize with
 *     amount in subunits (pesewas for GHS), our unique `reference`, and Popup V2
 *     `access_code` alongside the hosted fallback URL.
 *   • Verify: GET /transaction/verify/:reference — data.status is the
 *     transaction result (success/failed/abandoned/ongoing…); the top-level
 *     `status:true` only means the API call worked.
 *   • Webhooks: `Paystack-Signature: t=<unix>,v1=<keyid>:<hex>` =
 *     HMAC-SHA512(`${t}.${rawBody}`) with the whsec_ signing secret, 300s
 *     window; legacy `x-paystack-signature` = HMAC-SHA512(rawBody) with the
 *     secret key. Both are verified over the raw bytes, constant-time.
 *   • Test mode is selected by the sk_test_ key itself; no separate host.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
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

export interface PaystackOptions {
  secretKey: string;
  webhookSigningSecret?: string | null;
  fetchImpl?: FetchLike;
  now?: () => number;
}

const BASE = "https://api.paystack.co";

function hmacHex(algorithm: string, secret: string, body: string): string {
  return createHmac(algorithm, secret).update(body).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a.toLowerCase(), "utf8");
  const right = Buffer.from(b.toLowerCase(), "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function createPaystackAdapter(options: PaystackOptions): PaymentProviderAdapter {
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const nowSeconds = () => Math.floor((options.now?.() ?? Date.now()) / 1000);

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
    name: "paystack",

    async createTransaction(input: CreateTransactionInput): Promise<CreateTransactionResult> {
      const payload = await api("/transaction/initialize", {
        method: "POST",
        body: {
          amount: input.amountPesewas,
          currency: input.currency,
          reference: input.ourReference,
          callback_url: input.callbackUrl,
          channels: ["mobile_money", "card"],
          ...(input.donorEmail ? { email: input.donorEmail } : {}),
          metadata: {
            category: input.category,
            giving_reference: input.ourReference,
          },
        },
      });
      const data = (payload as { data?: { authorization_url?: string; access_code?: string; reference?: string } })?.data;
      if (!data?.authorization_url || !data.access_code) {
        throw new Error("Paystack did not return the secure popup access code.");
      }
      return {
        checkoutUrl: data.authorization_url,
        accessCode: data.access_code,
        checkoutMode: "popup",
        providerReference: data.reference ?? input.ourReference,
      };
    },

    async verifyTransaction(input: VerifyInput): Promise<NormalizedOutcome> {
      const payload = await api(`/transaction/verify/${encodeURIComponent(input.ourReference)}`);
      const data = (payload as { data?: Record<string, unknown> })?.data ?? {};
      const rawStatus = String(data.status ?? "");
      const status =
        rawStatus === "success"
          ? "succeeded"
          : rawStatus === "failed" || rawStatus === "abandoned"
            ? "failed"
            : rawStatus === "ongoing" || rawStatus === "pending" || rawStatus === "processing" || rawStatus === "queued"
              ? "pending"
              : "pending";
      const amount = typeof data.amount === "number" ? data.amount : null;
      const fees = typeof data.fees === "number" ? data.fees : null;
      return {
        status: status as NormalizedOutcome["status"],
        amountPesewas: amount,
        currency: typeof data.currency === "string" ? data.currency : null,
        providerReference: typeof data.reference === "string" ? data.reference : input.ourReference,
        providerTransactionId: data.id === undefined ? null : String(data.id),
        channel: typeof data.channel === "string" ? data.channel : null,
        feePesewas: fees,
        failureCode:
          rawStatus === "failed" || rawStatus === "abandoned"
            ? String(data.gateway_response ?? rawStatus)
            : null,
      };
    },

    verifyWebhookSignature(rawBody: string, headers: Headers): boolean {
      const modern = headers.get("paystack-signature");
      if (modern) {
        if (!options.webhookSigningSecret) return false;
        const parts = new Map<string, string[]>();
        for (const piece of modern.split(",")) {
          const eq = piece.indexOf("=");
          if (eq === -1) continue;
          const key = piece.slice(0, eq).trim();
          const value = piece.slice(eq + 1).trim();
          parts.set(key, [...(parts.get(key) ?? []), value]);
        }
        const t = parts.get("t")?.[0];
        const candidates = parts.get("v1") ?? [];
        if (!t || candidates.length === 0) return false;
        const timestamp = Number(t);
        if (!Number.isFinite(timestamp) || Math.abs(nowSeconds() - timestamp) > 300) return false;
        const expected = hmacHex("sha512", options.webhookSigningSecret, `${t}.${rawBody}`);
        return candidates.some((candidate) => {
          const sig = candidate.includes(":") ? candidate.slice(candidate.indexOf(":") + 1) : candidate;
          return safeEqualHex(sig, expected);
        });
      }
      const legacy = headers.get("x-paystack-signature");
      if (!legacy) return false;
      const expected = hmacHex("sha512", options.secretKey, rawBody);
      return safeEqualHex(legacy, expected);
    },

    parseWebhook(rawBody: string): ParsedWebhook {
      const payload = JSON.parse(rawBody) as {
        event?: string;
        data?: { reference?: string; id?: number | string };
      };
      const eventType = payload.event ?? "unknown";
      const reference = payload.data?.reference ?? null;
      const id = payload.data?.id ?? "";
      return {
        eventId: `${eventType}:${reference ?? ""}:${id}`,
        eventType,
        ourReference: reference,
        providerTransactionId: id === "" ? null : String(id),
      };
    },
  };
}
