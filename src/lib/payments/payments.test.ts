/**
 * Provider adapter + configuration tests.
 *
 * Everything runs against injected fakes: no network, no credentials, no real
 * provider. The properties pinned here are the security-relevant ones —
 * disabled-by-default configuration, live keys never enabling live checkout
 * on their own, webhook signatures verified constant-time over the raw body,
 * and amounts travelling as integer pesewas.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { paymentConfig } from "./config";
import { createPaystackAdapter } from "./paystack";
import { createFlutterwaveAdapter } from "./flutterwave";
import { createMockAdapter, mockWebhookSignature } from "./mock";
import { providerStatus } from "@/lib/ops/finance";
import type { FetchLike } from "./types";

function fakeFetch(responder: (url: string, body: unknown) => unknown): {
  fetchImpl: FetchLike;
  calls: { url: string; body: unknown; headers: Record<string, string> | undefined }[];
} {
  const calls: { url: string; body: unknown; headers: Record<string, string> | undefined }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, body, headers: init?.headers });
    return { ok: true, status: 200, json: async () => responder(url, body) };
  };
  return { fetchImpl, calls };
}

/* ------------------------------------------------------------ configuration */

test("payments are disabled with no configuration at all", () => {
  const config = paymentConfig({});
  assert.equal(config.mode, "disabled");
  assert.equal(config.enabled, false);
  assert.match(config.reason, /merchant account/i);
});

test("PAYMENTS_ENABLED alone does not enable anything without a provider", () => {
  assert.equal(paymentConfig({ PAYMENTS_ENABLED: "1" }).mode, "disabled");
});

test("Paystack test keys enable test mode only", () => {
  const config = paymentConfig({
    PAYMENTS_ENABLED: "1",
    PAYMENTS_PROVIDER: "paystack",
    PAYSTACK_SECRET_KEY: "sk_test_example",
  });
  assert.equal(config.mode, "test");
  assert.equal(config.enabled, true);
});

test("a live Paystack key without the owner approval switch stays disabled", () => {
  const config = paymentConfig({
    PAYMENTS_ENABLED: "1",
    PAYMENTS_PROVIDER: "paystack",
    PAYSTACK_SECRET_KEY: "sk_live_example",
  });
  assert.equal(config.mode, "disabled");
  assert.match(config.reason, /PAYMENTS_LIVE_ENABLED/);
});

test("live checkout needs live key AND PAYMENTS_LIVE_ENABLED=1", () => {
  const config = paymentConfig({
    PAYMENTS_ENABLED: "1",
    PAYMENTS_PROVIDER: "paystack",
    PAYSTACK_SECRET_KEY: "sk_live_example",
    PAYMENTS_LIVE_ENABLED: "1",
  });
  assert.equal(config.mode, "live");
});

test("legacy GIVING_PROVIDER_KEY still works as a test key source", () => {
  const config = paymentConfig({
    PAYMENTS_ENABLED: "1",
    PAYMENTS_PROVIDER: "paystack",
    GIVING_PROVIDER_KEY: "sk_test_legacy",
  });
  assert.equal(config.mode, "test");
});

test("Flutterwave live keys are gated the same way", () => {
  const base = { PAYMENTS_ENABLED: "1", PAYMENTS_PROVIDER: "flutterwave", FLUTTERWAVE_SECRET_KEY: "FLWSECK-live-x" };
  assert.equal(paymentConfig(base).mode, "disabled");
  assert.equal(paymentConfig({ ...base, PAYMENTS_LIVE_ENABLED: "1" }).mode, "live");
  assert.equal(
    paymentConfig({ ...base, FLUTTERWAVE_SECRET_KEY: "FLWSECK_TEST-x" }).mode,
    "test",
  );
});

test("mock sandbox is refused in production without the explicit flag", () => {
  const env = { PAYMENTS_ENABLED: "1", PAYMENTS_PROVIDER: "mock", NODE_ENV: "production" };
  assert.equal(paymentConfig(env).mode, "disabled");
  assert.equal(paymentConfig({ ...env, PAYMENTS_ALLOW_MOCK: "1" }).mode, "mock");
  assert.equal(paymentConfig({ PAYMENTS_ENABLED: "1", PAYMENTS_PROVIDER: "mock" }).mode, "mock");
});

test("providerStatus mirrors the config and never claims live checkout in test mode", () => {
  assert.equal(providerStatus({}).liveCheckoutEnabled, false);
  assert.equal(providerStatus({}).configured, false);
  const test = providerStatus({
    PAYMENTS_ENABLED: "1",
    PAYMENTS_PROVIDER: "paystack",
    PAYSTACK_SECRET_KEY: "sk_test_hint",
  });
  assert.equal(test.configured, true);
  assert.equal(test.liveCheckoutEnabled, false);
  assert.equal(test.mode, "test");
});

/* ----------------------------------------------------------------- Paystack */

test("Paystack initialization sends pesewas, our reference and returns Popup V2 access code", async () => {
  const { fetchImpl, calls } = fakeFetch(() => ({
    status: true,
    data: {
      authorization_url: "https://checkout.paystack.test/abc",
      access_code: "popup-access-code",
      reference: "OECI-PAY-1",
    },
  }));
  const adapter = createPaystackAdapter({ secretKey: "sk_test_a", fetchImpl });
  const result = await adapter.createTransaction({
    ourReference: "OECI-PAY-1",
    amountPesewas: 15_050,
    currency: "GHS",
    category: "tithe",
    donorName: "Ama",
    donorEmail: "ama@example.test",
    donorPhone: null,
    callbackUrl: "https://church.test/api/payments/callback?reference=OECI-PAY-1",
    webhookUrl: "https://church.test/api/payments/webhook/paystack",
  });
  assert.equal(result.checkoutUrl, "https://checkout.paystack.test/abc");
  assert.equal(result.accessCode, "popup-access-code");
  assert.equal(result.checkoutMode, "popup");
  assert.equal(calls[0]?.url, "https://api.paystack.co/transaction/initialize");
  const body = calls[0]?.body as Record<string, unknown>;
  assert.equal(body.amount, 15_050, "amount is integer pesewas");
  assert.equal(body.reference, "OECI-PAY-1");
  assert.deepEqual(body.channels, ["mobile_money", "card"]);
});

test("Paystack verification maps data.status, amount, fees and channel", async () => {
  const { fetchImpl } = fakeFetch(() => ({
    status: true,
    data: { status: "success", amount: 15_050, currency: "GHS", fees: 293, channel: "mobile_money", id: 991, reference: "OECI-PAY-1" },
  }));
  const adapter = createPaystackAdapter({ secretKey: "sk_test_a", fetchImpl });
  const outcome = await adapter.verifyTransaction({ ourReference: "OECI-PAY-1" });
  assert.equal(outcome.status, "succeeded");
  assert.equal(outcome.amountPesewas, 15_050);
  assert.equal(outcome.feePesewas, 293);
  assert.equal(outcome.channel, "mobile_money");
});

test("Paystack legacy webhook signature is HMAC-SHA512 over the raw body", () => {
  const secret = "sk_test_secret";
  const adapter = createPaystackAdapter({ secretKey: secret });
  const body = JSON.stringify({ event: "charge.success", data: { reference: "OECI-PAY-1", id: 1 } });
  const good = createHmac("sha512", secret).update(body).digest("hex");
  assert.equal(adapter.verifyWebhookSignature(body, new Headers({ "x-paystack-signature": good })), true);
  assert.equal(adapter.verifyWebhookSignature(body, new Headers({ "x-paystack-signature": "deadbeef" })), false);
  assert.equal(adapter.verifyWebhookSignature(`${body} `, new Headers({ "x-paystack-signature": good })), false, "re-serialised/altered bytes must fail");
  assert.equal(adapter.verifyWebhookSignature(body, new Headers()), false);
});

test("Paystack modern signature checks timestamp window and any v1 value", () => {
  const secret = "whsec_test_1";
  const adapter = createPaystackAdapter({ secretKey: "sk_test_a", webhookSigningSecret: secret, now: () => 1_700_000_100_000 });
  const body = JSON.stringify({ event: "charge.success", data: { reference: "OECI-PAY-1" } });
  const t = "1700000000";
  const sig = createHmac("sha512", secret).update(`${t}.${body}`).digest("hex");
  assert.equal(
    adapter.verifyWebhookSignature(body, new Headers({ "paystack-signature": `t=${t},v1=whk_1:${sig}` })),
    true,
  );
  const old = "1690000000";
  const oldSig = createHmac("sha512", secret).update(`${old}.${body}`).digest("hex");
  assert.equal(
    adapter.verifyWebhookSignature(body, new Headers({ "paystack-signature": `t=${old},v1=whk_1:${oldSig}` })),
    false,
    "a correctly signed but stale webhook is rejected",
  );
});

test("Paystack webhook parsing derives a stable event id and our reference", () => {
  const adapter = createPaystackAdapter({ secretKey: "sk_test_a" });
  const parsed = adapter.parseWebhook(
    JSON.stringify({ event: "charge.success", data: { reference: "OECI-PAY-9", id: 42 } }),
  );
  assert.equal(parsed.ourReference, "OECI-PAY-9");
  assert.equal(parsed.providerTransactionId, "42");
  assert.equal(parsed.eventId, "charge.success:OECI-PAY-9:42");
});

/* -------------------------------------------------------------- Flutterwave */

test("Flutterwave initialization sends cedis amount and tx_ref", async () => {
  const { fetchImpl, calls } = fakeFetch(() => ({ status: "success", data: { link: "https://checkout.flutterwave.test/x" } }));
  const adapter = createFlutterwaveAdapter({ secretKey: "FLWSECK_TEST-x", webhookSecret: "hash-secret", fetchImpl });
  const result = await adapter.createTransaction({
    ourReference: "OECI-PAY-2",
    amountPesewas: 15_050,
    currency: "GHS",
    category: "offering",
    donorName: null,
    donorEmail: null,
    donorPhone: null,
    callbackUrl: "https://church.test/api/payments/callback?reference=OECI-PAY-2",
    webhookUrl: "https://church.test/api/payments/webhook/flutterwave",
  });
  assert.equal(result.checkoutUrl, "https://checkout.flutterwave.test/x");
  const body = calls[0]?.body as Record<string, unknown>;
  assert.equal(body.tx_ref, "OECI-PAY-2");
  assert.equal(body.amount, 150.5);
});

test("Flutterwave webhook requires the exact verif-hash secret", () => {
  const adapter = createFlutterwaveAdapter({ secretKey: "FLWSECK_TEST-x", webhookSecret: "s3cr3t-hash" });
  const body = "{}";
  assert.equal(adapter.verifyWebhookSignature(body, new Headers({ "verif-hash": "s3cr3t-hash" })), true);
  assert.equal(adapter.verifyWebhookSignature(body, new Headers({ "verif-hash": "s3cr3t-hash!" })), false);
  assert.equal(adapter.verifyWebhookSignature(body, new Headers()), false);
});

test("Flutterwave verification converts cedis back to pesewas", async () => {
  const { fetchImpl } = fakeFetch(() => ({
    status: "success",
    data: { id: 77, tx_ref: "OECI-PAY-2", status: "successful", amount: 150.5, currency: "GHS", app_fee: 4.35, payment_type: "mobilemoneygh" },
  }));
  const adapter = createFlutterwaveAdapter({ secretKey: "FLWSECK_TEST-x", webhookSecret: "h", fetchImpl });
  const outcome = await adapter.verifyTransaction({ ourReference: "OECI-PAY-2", providerTransactionId: "77" });
  assert.equal(outcome.status, "succeeded");
  assert.equal(outcome.amountPesewas, 15_050);
  assert.equal(outcome.feePesewas, 435);
});

/* --------------------------------------------------------------------- mock */

test("mock webhook signature is HMAC-SHA256 over the raw body", () => {
  const adapter = createMockAdapter({ webhookSecret: "test-secret", baseUrl: "http://localhost:3000" });
  const body = JSON.stringify({ event: "charge.success" });
  const sig = mockWebhookSignature(body, "test-secret");
  assert.equal(adapter.verifyWebhookSignature(body, new Headers({ "x-mock-signature": sig })), true);
  assert.equal(adapter.verifyWebhookSignature(body, new Headers({ "x-mock-signature": "00" })), false);
});
