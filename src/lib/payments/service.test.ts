/**
 * Payment-service integration tests against a real PostgreSQL-compatible
 * engine (PGlite) with the full migration set applied. The provider is a
 * stub adapter whose outcomes the test controls — no network, no keys.
 *
 * Proven here, end to end:
 *   • server-created pending payment + giving ledger row (no receipt yet);
 *   • a verified success marks the ledger verified AND issues exactly one
 *     receipt — a duplicate webhook afterwards changes nothing;
 *   • a forged webhook (bad signature) is rejected and moves no money state;
 *   • a success claim with the wrong amount goes to needs_review with NO
 *     receipt;
 *   • failed/cancelled outcomes land honestly;
 *   • manual verification never applies to provider rows (checked at the
 *     ops-action guard level in ops-guards-style source tests).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import type { Queryable } from "@/lib/db";
import { createPaymentService } from "./service";
import { paymentConfig } from "./config";
import { mockWebhookSignature } from "./mock";
import type {
  CreateTransactionInput,
  NormalizedOutcome,
  PaymentProviderAdapter,
  VerifyInput,
} from "./types";

async function migratedDb(): Promise<{ queryable: Queryable; runTx: PaymentServiceDepsTx; close: () => Promise<void> }> {
  const db = await PGlite.create();
  const queryable: Queryable = {
    async query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
      const result = await db.query<T>(sql, params as unknown[] | undefined);
      return result.rows as T[];
    },
    async exec(sql: string) {
      await db.exec(sql);
    },
  };
  for (const migration of MIGRATIONS) {
    await queryable.exec("BEGIN");
    try {
      await queryable.exec(migration.sql);
      await queryable.query("INSERT INTO schema_migrations (name) VALUES ($1)", [migration.name]);
      await queryable.exec("COMMIT");
    } catch (error) {
      await queryable.exec("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }
  const runTx: PaymentServiceDepsTx = async (fn) => {
    await queryable.exec("BEGIN");
    try {
      const result = await fn(queryable);
      await queryable.exec("COMMIT");
      return result;
    } catch (error) {
      await queryable.exec("ROLLBACK").catch(() => undefined);
      throw error;
    }
  };
  return { queryable, runTx, close: () => db.close() };
}

type PaymentServiceDepsTx = <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;

const SECRET = "service-test-secret";

function stubAdapter(outcomes: Map<string, NormalizedOutcome>): PaymentProviderAdapter {
  return {
    name: "mock",
    async createTransaction(input: CreateTransactionInput) {
      return { checkoutUrl: `https://sandbox.test/${input.ourReference}`, providerReference: input.ourReference };
    },
    async verifyTransaction(input: VerifyInput) {
      return (
        outcomes.get(input.ourReference) ?? {
          status: "pending",
          amountPesewas: null,
          currency: null,
          providerReference: input.ourReference,
          providerTransactionId: null,
          channel: "mobile_money",
          feePesewas: null,
          failureCode: null,
        }
      );
    },
    verifyWebhookSignature(rawBody: string, headers: Headers) {
      return headers.get("x-mock-signature") === mockWebhookSignature(rawBody, SECRET);
    },
    parseWebhook(rawBody: string) {
      const payload = JSON.parse(rawBody) as { eventId?: string; data?: { reference?: string } };
      return {
        eventId: payload.eventId ?? `evt-${payload.data?.reference}`,
        eventType: "charge.success",
        ourReference: payload.data?.reference ?? null,
        providerTransactionId: null,
      };
    },
  };
}

function serviceFor(queryable: Queryable, runTx: PaymentServiceDepsTx, outcomes: Map<string, NormalizedOutcome>) {
  return createPaymentService({
    query: queryable,
    runTx,
    adapter: stubAdapter(outcomes),
    config: { ...paymentConfig({ PAYMENTS_ENABLED: "1", PAYMENTS_PROVIDER: "mock" }), webhookSecret: SECRET },
    baseUrl: "https://church.test",
  });
}

function webhookBody(reference: string, eventId = `evt-${reference}`): string {
  return JSON.stringify({ eventId, data: { reference } });
}

function signedHeaders(body: string): Headers {
  return new Headers({ "x-mock-signature": mockWebhookSignature(body, SECRET) });
}

test("verified success issues exactly one receipt; duplicate webhook is a no-op", async () => {
  const { queryable, runTx, close } = await migratedDb();
  try {
    const outcomes = new Map<string, NormalizedOutcome>();
    const service = serviceFor(queryable, runTx, outcomes);

    const created = await service.createPayment({
      amountPesewas: 15_000,
      category: "tithe",
      donorName: "Ama Mensah",
      donorEmail: "ama@example.test",
    });
    assert.match(created.reference, /^OECI-PAY-\d{8}-[0-9a-f]{32}$/);
    assert.equal(created.checkoutUrl, `https://sandbox.test/${created.reference}`);

    // Before verification: pending, and crucially the ledger has NO receipt.
    let status = await service.getPublicStatus(created.reference);
    assert.equal(status?.status, "pending");
    assert.equal(status?.receiptNo, null);

    outcomes.set(created.reference, {
      status: "succeeded",
      amountPesewas: 15_000,
      currency: "GHS",
      providerReference: created.reference,
      providerTransactionId: "txn-1",
      channel: "mobile_money",
      feePesewas: 293,
      failureCode: null,
    });

    const body = webhookBody(created.reference);
    const first = await service.processWebhook(body, signedHeaders(body));
    assert.deepEqual(first, { httpStatus: 200, outcome: "processed" });

    status = await service.getPublicStatus(created.reference);
    assert.equal(status?.status, "succeeded");
    assert.match(status?.receiptNo ?? "", /^OECI-\d{8}-\d{4}$/);
    const receiptNo = status?.receiptNo;

    // Duplicate delivery (provider retry): acknowledged, nothing changes.
    const dup = await service.processWebhook(body, signedHeaders(body));
    assert.deepEqual(dup, { httpStatus: 200, outcome: "duplicate" });
    status = await service.getPublicStatus(created.reference);
    assert.equal(status?.receiptNo, receiptNo);

    // Re-verification must also be idempotent.
    status = await service.verifyAndApply(created.reference);
    assert.equal(status?.receiptNo, receiptNo);

    const giving = await queryable.query<{ status: string; receipt_no: string | null; method: string }>(
      "SELECT status, receipt_no, method FROM giving_records WHERE transaction_ref = $1",
      [created.reference],
    );
    assert.equal(giving[0]?.status, "verified");
    assert.equal(giving[0]?.method, "provider");
    assert.equal(giving[0]?.receipt_no, receiptNo);
  } finally {
    await close();
  }
});

test("a forged webhook is rejected 401 and moves no money state", async () => {
  const { queryable, runTx, close } = await migratedDb();
  try {
    const outcomes = new Map<string, NormalizedOutcome>();
    const service = serviceFor(queryable, runTx, outcomes);
    const created = await service.createPayment({ amountPesewas: 5_000, category: "offering" });
    outcomes.set(created.reference, {
      status: "succeeded", amountPesewas: 5_000, currency: "GHS",
      providerReference: created.reference, providerTransactionId: "t", channel: "card",
      feePesewas: null, failureCode: null,
    });
    const body = webhookBody(created.reference);
    const forged = await service.processWebhook(
      body,
      new Headers({ "x-mock-signature": mockWebhookSignature(body, "wrong-secret") }),
    );
    assert.equal(forged.httpStatus, 401);
    assert.equal(forged.outcome, "rejected_signature");
    const status = await service.getPublicStatus(created.reference);
    assert.equal(status?.status, "pending");
    assert.equal(status?.receiptNo, null);
    const events = await queryable.query<{ signature_valid: boolean; outcome: string }>(
      "SELECT signature_valid, outcome FROM payment_webhook_events",
    );
    assert.equal(events[0]?.signature_valid, false);
    assert.equal(events[0]?.outcome, "rejected_signature");
  } finally {
    await close();
  }
});

test("a success claim with the wrong amount goes to needs_review with no receipt", async () => {
  const { queryable, runTx, close } = await migratedDb();
  try {
    const outcomes = new Map<string, NormalizedOutcome>();
    const service = serviceFor(queryable, runTx, outcomes);
    const created = await service.createPayment({ amountPesewas: 10_000, category: "missions" });
    outcomes.set(created.reference, {
      status: "succeeded", amountPesewas: 9_999, currency: "GHS",
      providerReference: created.reference, providerTransactionId: "t", channel: "mobile_money",
      feePesewas: null, failureCode: null,
    });
    const body = webhookBody(created.reference);
    const result = await service.processWebhook(body, signedHeaders(body));
    assert.equal(result.httpStatus, 200);
    const status = await service.getPublicStatus(created.reference);
    assert.equal(status?.status, "needs_review");
    assert.equal(status?.receiptNo, null);
    const giving = await queryable.query<{ status: string }>(
      "SELECT status FROM giving_records WHERE transaction_ref = $1",
      [created.reference],
    );
    assert.equal(giving[0]?.status, "pending", "ledger must not read verified on a mismatch");
  } finally {
    await close();
  }
});

test("failed and cancelled outcomes land without receipts", async () => {
  const { queryable, runTx, close } = await migratedDb();
  try {
    const outcomes = new Map<string, NormalizedOutcome>();
    const service = serviceFor(queryable, runTx, outcomes);

    const failed = await service.createPayment({ amountPesewas: 2_500, category: "welfare" });
    outcomes.set(failed.reference, {
      status: "failed", amountPesewas: 2_500, currency: "GHS",
      providerReference: failed.reference, providerTransactionId: "t", channel: "mobile_money",
      feePesewas: null, failureCode: "insufficient_funds",
    });
    await service.verifyAndApply(failed.reference);
    assert.equal((await service.getPublicStatus(failed.reference))?.status, "failed");

    const cancelled = await service.createPayment({ amountPesewas: 2_500, category: "welfare" });
    outcomes.set(cancelled.reference, {
      status: "cancelled", amountPesewas: null, currency: null,
      providerReference: cancelled.reference, providerTransactionId: null, channel: null,
      feePesewas: null, failureCode: "user_cancelled",
    });
    await service.verifyAndApply(cancelled.reference);
    const c = await service.getPublicStatus(cancelled.reference);
    assert.equal(c?.status, "cancelled");
    assert.equal(c?.receiptNo, null);
  } finally {
    await close();
  }
});

test("createPayment rejects invalid amounts, inactive categories and disabled config", async () => {
  const { queryable, runTx, close } = await migratedDb();
  try {
    const outcomes = new Map<string, NormalizedOutcome>();
    const service = serviceFor(queryable, runTx, outcomes);
    await assert.rejects(() => service.createPayment({ amountPesewas: 0, category: "tithe" }), /greater than zero/);
    await assert.rejects(
      () => service.createPayment({ amountPesewas: 1.5, category: "tithe" }),
      /greater than zero/,
    );
    await assert.rejects(
      () => service.createPayment({ amountPesewas: 100, category: "no-such-category" }),
      /category/i,
    );
    await queryable.exec(
      "INSERT INTO giving_categories (value, label, is_active) VALUES ('appeal-2026', 'Appeal 2026', false)",
    );
    await assert.rejects(
      () => service.createPayment({ amountPesewas: 100, category: "appeal-2026" }),
      /category/i,
      "an inactive category cannot be used for new payments",
    );

    const disabled = createPaymentService({
      query: queryable,
      runTx,
      adapter: null,
      config: paymentConfig({}),
      baseUrl: "https://church.test",
    });
    await assert.rejects(
      () => disabled.createPayment({ amountPesewas: 100, category: "tithe" }),
      /not configured/i,
    );
    const body = webhookBody("OECI-PAY-20260101-0123456789abcdef0123456789abcdef");
    assert.equal((await disabled.processWebhook(body, signedHeaders(body))).httpStatus, 503);
  } finally {
    await close();
  }
});

test("stale pending payments expire lazily on read", async () => {
  const { queryable, runTx, close } = await migratedDb();
  try {
    const outcomes = new Map<string, NormalizedOutcome>();
    const service = serviceFor(queryable, runTx, outcomes);
    const created = await service.createPayment({ amountPesewas: 700, category: "seed" });
    await queryable.exec(
      `UPDATE payment_transactions SET expires_at = now() - interval '1 minute' WHERE our_reference = '${created.reference}'`,
    );
    const status = await service.getPublicStatus(created.reference);
    assert.equal(status?.status, "expired");
    assert.equal(status?.receiptNo, null);
  } finally {
    await close();
  }
});
