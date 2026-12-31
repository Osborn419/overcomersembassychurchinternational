/**
 * Online giving payment service — the only path by which money state moves.
 *
 * Invariants (see docs/reviews/giving/online-payments-google-implementation.md):
 *   • OECI creates the payment and its reference on the server. The browser
 *     supplies amount/category/donor details only; the amount is re-validated
 *     here in integer pesewas.
 *   • Neither a browser redirect nor a webhook body is proof of payment. A
 *     webhook triggers a server-side verification call; only a verified
 *     outcome whose amount, currency and reference match the row OECI created
 *     may mark the ledger verified and issue a receipt.
 *   • Every transition is idempotent: the payment row is locked, terminal
 *     states do not regress, duplicate webhooks (unique provider event id)
 *     are acknowledged and ignored, and a receipt number is allocated once.
 *   • Manual Mobile Money recording (src/lib/actions/ops.ts) is untouched.
 *     Online rows are `method='provider'` and can never be hand-verified.
 */
import { createHash, randomBytes } from "node:crypto";
import { q as globalQ, transaction as globalTransaction, type Queryable } from "@/lib/db";
import { receiptNumber } from "@/lib/ops/finance";
import { paymentConfig, type PaymentConfig } from "./config";
import { createPaystackAdapter } from "./paystack";
import { createFlutterwaveAdapter } from "./flutterwave";
import { createMockAdapter } from "./mock";
import { siteUrl } from "@/lib/env";
import { isUsableGivingCategory } from "./categories";
import type {
  NormalizedOutcome,
  NormalizedStatus,
  PaymentProviderAdapter,
} from "./types";

export interface PaymentServiceDeps {
  query: Queryable;
  runTx: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;
  adapter: PaymentProviderAdapter | null;
  config: PaymentConfig;
  /** Absolute origin used to build callback/webhook/checkout URLs. */
  baseUrl: string;
  now?: () => Date;
}

export class PaymentServiceError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "PaymentServiceError";
    this.code = code;
  }
}

interface PaymentRow {
  id: string;
  givingRecordId: string;
  provider: string;
  ourReference: string;
  providerReference: string | null;
  providerTransactionId: string | null;
  amountPesewas: number;
  currency: string;
  status: string;
  channel: string | null;
  failureCode: string | null;
  donorEmail: string | null;
  expiresAt: string | null;
  receiptIssuedAt: string | null;
  createdAt: string;
}

interface GivingRow {
  id: string;
  amountPesewas: number;
  currency: string;
  category: string;
  status: string;
  paidOn: string;
  receiptNo: string | null;
  donorName: string | null;
}

const PAYMENT_SELECT = `SELECT id, giving_record_id AS "givingRecordId", provider,
       our_reference AS "ourReference", provider_reference AS "providerReference",
       provider_transaction_id AS "providerTransactionId", amount_pesewas AS "amountPesewas",
       currency, status, channel, failure_code AS "failureCode",
       donor_email AS "donorEmail", expires_at AS "expiresAt",
       receipt_issued_at AS "receiptIssuedAt", created_at AS "createdAt"
  FROM payment_transactions`;

export function newPaymentReference(now = new Date()): string {
  const day = now.toISOString().slice(0, 10).replace(/-/g, "");
  return `OECI-PAY-${day}-${randomBytes(16).toString("hex")}`;
}

const MAX_AMOUNT_PESEWAS = 100_000_000; // GH₵1,000,000 — mirrors finance.parseAmountToPesewas
const PAYMENT_TTL_MINUTES = 30;

export interface CreatePaymentInput {
  amountPesewas: number;
  category: string;
  donorName?: string | null;
  donorEmail?: string | null;
  donorPhone?: string | null;
  donorProfileId?: string | null;
}

export interface PublicPaymentStatus {
  reference: string;
  status: string;
  amountPesewas: number;
  currency: string;
  category: string;
  paidOn: string;
  receiptNo: string | null;
  channel: string | null;
  createdAt: string;
}

export interface WebhookResult {
  httpStatus: number;
  outcome: string;
}

async function audit(
  tx: Queryable,
  action: string,
  payment: PaymentRow,
  summary: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await tx.query(
    `INSERT INTO activity_log (actor_id, actor_email, action, entity_type, entity_id, summary, metadata)
     VALUES (NULL, NULL, $1, 'payment_transaction', $2, $3, $4)`,
    [action, payment.id, summary, metadata ?? { reference: payment.ourReference }],
  );
}

const TRANSITIONS: Record<string, string[]> = {
  succeeded: ["pending", "processing", "expired", "needs_review"],
  failed: ["pending", "processing", "needs_review"],
  cancelled: ["pending", "processing"],
  expired: ["pending", "processing"],
  needs_review: ["pending", "processing"],
  refunded: ["succeeded", "partially_refunded"],
  partially_refunded: ["succeeded", "partially_refunded"],
};

export function createPaymentService(deps: PaymentServiceDeps) {
  const now = deps.now ?? (() => new Date());

  async function loadPayment(
    query: Queryable,
    by: { reference?: string; providerTransactionId?: string },
    lock = false,
  ): Promise<(PaymentRow & { giving: GivingRow }) | null> {
    const suffix = lock ? " FOR UPDATE" : "";
    let rows: PaymentRow[];
    if (by.reference) {
      rows = await query.query<PaymentRow>(`${PAYMENT_SELECT} WHERE our_reference = $1${suffix}`, [
        by.reference,
      ]);
    } else if (by.providerTransactionId) {
      rows = await query.query<PaymentRow>(
        `${PAYMENT_SELECT} WHERE provider_transaction_id = $1${suffix}`,
        [by.providerTransactionId],
      );
    } else {
      return null;
    }
    const payment = rows[0];
    if (!payment) return null;
    const givingRows = await query.query<GivingRow>(
      `SELECT id, amount_pesewas AS "amountPesewas", currency, category, status,
              to_char(paid_on, 'YYYY-MM-DD') AS "paidOn", receipt_no AS "receiptNo", donor_name AS "donorName"
         FROM giving_records WHERE id = $1`,
      [payment.givingRecordId],
    );
    const giving = givingRows[0];
    if (!giving) return null;
    return { ...payment, giving };
  }

  /**
   * Apply a verified provider outcome inside a transaction. Returns whether
   * anything changed. Safe to call repeatedly with the same outcome.
   */
  async function applyOutcome(
    tx: Queryable,
    paymentId: string,
    outcome: NormalizedOutcome,
    source: "webhook" | "verify" | "callback" | "admin" | "mock",
  ): Promise<{ applied: boolean; status: string; duplicate: boolean }> {
    const locked = await tx.query<PaymentRow>(`${PAYMENT_SELECT} WHERE id = $1 FOR UPDATE`, [paymentId]);
    const payment = locked[0];
    if (!payment) throw new PaymentServiceError("Payment not found.", "not_found");
    const givingRows = await tx.query<GivingRow>(
      `SELECT id, amount_pesewas AS "amountPesewas", currency, category, status,
              to_char(paid_on, 'YYYY-MM-DD') AS "paidOn", receipt_no AS "receiptNo", donor_name AS "donorName"
         FROM giving_records WHERE id = $1 FOR UPDATE`,
      [payment.givingRecordId],
    );
    const giving = givingRows[0];
    if (!giving) throw new PaymentServiceError("Ledger record not found.", "ledger_missing");

    let target: NormalizedStatus | "needs_review" = outcome.status;
    if (target === "pending" || target === "processing") {
      if (payment.status === "pending" && target === "processing") target = "processing";
      else target = payment.status as NormalizedStatus;
    }

    // A success claim whose amount/currency does not match OUR row is never
    // applied as success — it goes to needs_review for a finance officer.
    if (
      outcome.status === "succeeded" &&
      target === "succeeded" &&
      (outcome.amountPesewas === null ||
        outcome.amountPesewas !== payment.amountPesewas ||
        (outcome.currency !== null && outcome.currency !== payment.currency))
    ) {
      target = "needs_review";
    }

    const allowedFrom = TRANSITIONS[target] ?? [];
    if (!allowedFrom.includes(payment.status) || target === payment.status) {
      return { applied: false, status: payment.status, duplicate: true };
    }

    const providerRef = outcome.providerReference ?? payment.providerReference;
    const providerTxId = outcome.providerTransactionId ?? payment.providerTransactionId;
    const fee = outcome.feePesewas;

    if (target === "succeeded") {
      // Allocate the receipt number exactly once, inside the same tx.
      let allocated: string | null = giving.receiptNo;
      for (let attempt = 0; attempt < 5 && !allocated; attempt += 1) {
        const seqRows = await tx.query<{ next: number }>(
          `SELECT COALESCE(MAX(NULLIF(regexp_replace(receipt_no, '^.*-', ''), '')::int), 0) + 1 AS next
             FROM giving_records WHERE paid_on = $1::date`,
          [giving.paidOn],
        );
        const candidate = receiptNumber(giving.paidOn, (seqRows[0]?.next ?? 1) + attempt);
        const updated = await tx.query<{ id: string }>(
          `UPDATE giving_records
              SET status = 'verified', verified_at = now(), receipt_no = $2, updated_at = now()
            WHERE id = $1 AND receipt_no IS NULL
            RETURNING id`,
          [giving.id, candidate],
        );
        if (updated[0]) allocated = candidate;
      }
      if (!allocated) {
        throw new PaymentServiceError("Could not allocate a receipt number.", "receipt_allocation_failed");
      }
      await tx.query(
        `UPDATE payment_transactions
            SET status = 'succeeded', verified_at = now(), receipt_issued_at = now(),
                provider_reference = COALESCE($2, provider_reference),
                provider_transaction_id = COALESCE($3, provider_transaction_id),
                channel = COALESCE($4, channel), fee_pesewas = COALESCE($5, fee_pesewas),
                failure_code = NULL, updated_at = now()
          WHERE id = $1`,
        [payment.id, providerRef, providerTxId, outcome.channel, fee],
      );
      await audit(tx, "payment.succeeded", payment, `Online giving verified (${source}); receipt ${allocated}`);
      return { applied: true, status: "succeeded", duplicate: false };
    }

    if (target === "refunded" || target === "partially_refunded") {
      await tx.query(
        `UPDATE payment_transactions SET status = $2, failure_code = 'refunded', updated_at = now() WHERE id = $1`,
        [payment.id, target],
      );
      await tx.query(
        `UPDATE giving_records SET status = 'refunded', updated_at = now() WHERE id = $1`,
        [giving.id],
      );
      await audit(tx, "payment.refunded", payment, `Online giving marked ${target} (${source})`);
      return { applied: true, status: target, duplicate: false };
    }

    if (target === "needs_review") {
      await tx.query(
        `UPDATE payment_transactions
            SET status = 'needs_review', failure_code = 'amount_mismatch',
                provider_reference = COALESCE($2, provider_reference),
                provider_transaction_id = COALESCE($3, provider_transaction_id),
                updated_at = now()
          WHERE id = $1`,
        [payment.id, providerRef, providerTxId],
      );
      await audit(
        tx,
        "payment.needs_review",
        payment,
        `Provider success claim did not match the expected amount/currency (${source}); held for finance review`,
      );
      return { applied: true, status: "needs_review", duplicate: false };
    }

    // failed | cancelled | expired | processing
    await tx.query(
      `UPDATE payment_transactions
          SET status = $2, failure_code = COALESCE($3, failure_code),
              provider_reference = COALESCE($4, provider_reference),
              provider_transaction_id = COALESCE($5, provider_transaction_id),
              channel = COALESCE($6, channel), fee_pesewas = COALESCE($7, fee_pesewas),
              updated_at = now()
        WHERE id = $1`,
      [payment.id, target, outcome.failureCode, providerRef, providerTxId, outcome.channel, fee],
    );
    if (target === "failed" || target === "cancelled" || target === "expired") {
      await tx.query(`UPDATE giving_records SET status = $2, updated_at = now() WHERE id = $1`, [
        giving.id,
        target,
      ]);
    }
    await audit(tx, `payment.${target}`, payment, `Online giving ${target} (${source})`);
    return { applied: true, status: target, duplicate: false };
  }

  /** Retry once or twice on a receipt-number unique clash with a concurrent tx. */
  async function applyOutcomeWithRetry(
    paymentId: string,
    outcome: NormalizedOutcome,
    source: Parameters<typeof applyOutcome>[3],
  ) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await deps.runTx((tx) => applyOutcome(tx, paymentId, outcome, source));
      } catch (error) {
        if (attempt < 2 && /duplicate key|unique/i.test(String(error))) continue;
        throw error;
      }
    }
    throw new PaymentServiceError("Could not apply the payment outcome.", "apply_failed");
  }

  async function expireIfStale(loaded: PaymentRow & { giving: GivingRow }): Promise<string> {
    if (
      (loaded.status === "pending" || loaded.status === "processing") &&
      loaded.expiresAt &&
      new Date(loaded.expiresAt).getTime() < now().getTime()
    ) {
      const result = await applyOutcomeWithRetry(
        loaded.id,
        {
          status: "expired",
          amountPesewas: loaded.amountPesewas,
          currency: loaded.currency,
          providerReference: loaded.providerReference,
          providerTransactionId: loaded.providerTransactionId,
          channel: loaded.channel,
          feePesewas: null,
          failureCode: "expired",
        },
        "verify",
      );
      return result.status;
    }
    return loaded.status;
  }

  async function getPublicStatus(reference: string): Promise<PublicPaymentStatus | null> {
    const loaded = await loadPayment(deps.query, { reference });
    if (!loaded) return null;
    const status = await expireIfStale(loaded);
    const fresh = status !== loaded.status ? await loadPayment(deps.query, { reference }) : loaded;
    if (!fresh) return null;
    return {
      reference: fresh.ourReference,
      status,
      amountPesewas: fresh.amountPesewas,
      currency: fresh.currency,
      category: fresh.giving.category,
      paidOn: fresh.giving.paidOn,
      receiptNo: fresh.giving.receiptNo,
      channel: fresh.channel,
      createdAt: fresh.createdAt,
    };
  }

  return {
    config: deps.config,

    async createPayment(input: CreatePaymentInput) {
      if (!deps.adapter || !deps.config.enabled) {
        throw new PaymentServiceError(
          "Online giving is not configured yet. Please use the Mobile Money accounts below.",
          "not_configured",
        );
      }
      if (!Number.isSafeInteger(input.amountPesewas) || input.amountPesewas <= 0) {
        throw new PaymentServiceError("Enter an amount greater than zero.", "invalid_amount");
      }
      if (input.amountPesewas > MAX_AMOUNT_PESEWAS) {
        throw new PaymentServiceError("That amount is too large. Please contact the church office.", "invalid_amount");
      }
      if (!(await isUsableGivingCategory(deps.query, input.category))) {
        throw new PaymentServiceError("Choose a giving category.", "invalid_category");
      }
      const donorEmail = input.donorEmail?.trim().toLowerCase() || null;
      if (donorEmail && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(donorEmail)) {
        throw new PaymentServiceError("Enter a valid email address for your receipt, or leave it blank.", "invalid_email");
      }

      const ourReference = newPaymentReference(now());
      const paidOn = now().toISOString().slice(0, 10);
      const expiresAt = new Date(now().getTime() + PAYMENT_TTL_MINUTES * 60_000);

      const created = await deps.runTx(async (tx) => {
        const givingRows = await tx.query<{ id: string }>(
          `INSERT INTO giving_records
             (donor_name, donor_phone, donor_profile_id, method, amount_pesewas, currency,
              category, transaction_ref, paid_on, status, note, created_by)
           VALUES ($1, $2, $3, 'provider', $4, 'GHS', $5, $6, $7::date, 'pending', NULL, $8)
           RETURNING id`,
          [
            input.donorName?.trim() || null,
            input.donorPhone?.trim() || null,
            input.donorProfileId ?? null,
            input.amountPesewas,
            input.category,
            ourReference,
            paidOn,
            input.donorProfileId ?? null,
          ],
        );
        const givingId = givingRows[0]?.id;
        if (!givingId) throw new PaymentServiceError("Could not start the payment.", "create_failed");
        const paymentRows = await tx.query<{ id: string }>(
          `INSERT INTO payment_transactions
             (giving_record_id, provider, our_reference, amount_pesewas, currency, status, donor_email, expires_at)
           VALUES ($1, $2, $3, $4, 'GHS', 'pending', $5, $6)
           RETURNING id`,
          [givingId, deps.config.provider, ourReference, input.amountPesewas, donorEmail, expiresAt],
        );
        return { givingId, paymentId: paymentRows[0]?.id ?? null };
      });

      const base = deps.baseUrl.replace(/\/$/, "");
      let checkoutUrl: string;
      let accessCode: string | null = null;
      let checkoutMode: "popup" | "redirect" = "redirect";
      try {
        const result = await deps.adapter.createTransaction({
          ourReference,
          amountPesewas: input.amountPesewas,
          currency: "GHS",
          category: input.category,
          donorName: input.donorName?.trim() || null,
          donorEmail,
          donorPhone: input.donorPhone?.trim() || null,
          callbackUrl: `${base}/api/payments/callback?reference=${encodeURIComponent(ourReference)}`,
          webhookUrl: `${base}/api/payments/webhook/${deps.config.provider}`,
        });
        checkoutUrl = result.checkoutUrl;
        accessCode = result.accessCode ?? null;
        checkoutMode = result.checkoutMode ?? "redirect";
        if (result.providerReference) {
          await deps.query.query(
            `UPDATE payment_transactions SET provider_reference = $2, updated_at = now() WHERE id = $1`,
            [created.paymentId, result.providerReference],
          );
        }
      } catch {
        // Provider could not start the checkout: record the failure honestly
        // (no phantom pending payment is left for the donor to chase).
        await deps.runTx(async (tx) => {
          await tx.query(
            `UPDATE payment_transactions SET status = 'failed', failure_code = 'provider_create_failed', updated_at = now()
              WHERE our_reference = $1`,
            [ourReference],
          );
          await tx.query(
            `UPDATE giving_records SET status = 'failed', updated_at = now() WHERE transaction_ref = $1`,
            [ourReference],
          );
        }).catch(() => undefined);
        throw new PaymentServiceError(
          "The payment provider could not start checkout. Please try again or use Mobile Money below.",
          "provider_unavailable",
        );
      }

      return {
        reference: ourReference,
        checkoutUrl,
        accessCode,
        checkoutMode,
        paymentStatus: "pending" as const,
        mode: deps.config.mode,
      };
    },

    async processWebhook(rawBody: string, headers: Headers): Promise<WebhookResult> {
      if (!deps.adapter || !deps.config.enabled) {
        return { httpStatus: 503, outcome: "not_configured" };
      }
      const provider = deps.config.provider as string;
      const payloadHash = createHash("sha256").update(rawBody).digest("hex");
      const signatureValid = deps.adapter.verifyWebhookSignature(rawBody, headers);

      let parsed: ReturnType<PaymentProviderAdapter["parseWebhook"]> | null = null;
      try {
        parsed = deps.adapter.parseWebhook(rawBody);
      } catch {
        parsed = null;
      }

      if (!signatureValid) {
        await deps.query
          .query(
            `INSERT INTO payment_webhook_events
               (provider, provider_event_id, payment_reference, event_type, signature_valid, payload_hash, outcome)
             VALUES ($1, $2, $3, $4, false, $5, 'rejected_signature')`,
            [provider, parsed?.eventId ?? null, parsed?.ourReference ?? null, parsed?.eventType ?? null, payloadHash],
          )
          .catch(() => undefined);
        await deps.query
          .query(
            `INSERT INTO activity_log (actor_id, actor_email, action, entity_type, summary, metadata)
             VALUES (NULL, NULL, 'payment.webhook_signature_failed', 'payment_webhook_event', $1, $2)`,
            [
              `Rejected a ${provider} webhook with an invalid signature`,
              { payloadHash },
            ],
          )
          .catch(() => undefined);
        return { httpStatus: 401, outcome: "rejected_signature" };
      }

      if (!parsed) {
        await deps.query
          .query(
            `INSERT INTO payment_webhook_events
               (provider, provider_event_id, payment_reference, event_type, signature_valid, payload_hash, outcome)
             VALUES ($1, NULL, NULL, NULL, true, $2, 'unparseable')`,
            [provider, payloadHash],
          )
          .catch(() => undefined);
        return { httpStatus: 400, outcome: "unparseable" };
      }

      // Idempotency gate: one provider event is processed exactly once.
      const inserted = await deps.query.query<{ id: string }>(
        `INSERT INTO payment_webhook_events
           (provider, provider_event_id, payment_reference, event_type, signature_valid, payload_hash, outcome)
         VALUES ($1, $2, $3, $4, true, $5, 'received')
         ON CONFLICT (provider, provider_event_id) WHERE provider_event_id IS NOT NULL DO NOTHING
         RETURNING id`,
        [provider, parsed.eventId, parsed.ourReference, parsed.eventType, payloadHash],
      );
      if (!inserted[0]) return { httpStatus: 200, outcome: "duplicate" };
      const eventRowId = inserted[0].id;

      const loaded = await loadPayment(deps.query, {
        reference: parsed.ourReference ?? undefined,
        providerTransactionId: parsed.ourReference ? undefined : (parsed.providerTransactionId ?? undefined),
      });
      if (!loaded) {
        await deps.query.query(
          `UPDATE payment_webhook_events SET outcome = 'unknown_reference', processed_at = now() WHERE id = $1`,
          [eventRowId],
        );
        return { httpStatus: 200, outcome: "unknown_reference" };
      }

      let outcome: NormalizedOutcome;
      try {
        outcome = await deps.adapter.verifyTransaction({
          ourReference: loaded.ourReference,
          providerReference: loaded.providerReference,
          providerTransactionId: parsed.providerTransactionId ?? loaded.providerTransactionId,
        });
      } catch {
        await deps.query.query(
          `UPDATE payment_webhook_events SET outcome = 'verify_failed_retryable', processed_at = now() WHERE id = $1`,
          [eventRowId],
        );
        return { httpStatus: 500, outcome: "verify_failed_retryable" };
      }

      const applied = await applyOutcomeWithRetry(loaded.id, outcome, "webhook");
      await deps.query.query(
        `UPDATE payment_webhook_events SET outcome = $2, processed_at = now() WHERE id = $1`,
        [eventRowId, applied.applied ? "processed" : "duplicate_state"],
      );
      return { httpStatus: 200, outcome: applied.applied ? "processed" : "duplicate_state" };
    },

    /** Re-verify one payment with the provider (callback landing / admin reconcile). */
    async verifyAndApply(
      reference: string,
      opts: { providerTransactionId?: string | null; source?: "callback" | "admin" } = {},
    ): Promise<PublicPaymentStatus | null> {
      const loaded = await loadPayment(deps.query, { reference });
      if (!loaded) return null;
      if (deps.adapter && deps.config.enabled) {
        try {
          const outcome = await deps.adapter.verifyTransaction({
            ourReference: loaded.ourReference,
            providerReference: loaded.providerReference,
            providerTransactionId: opts.providerTransactionId ?? loaded.providerTransactionId,
          });
          await applyOutcomeWithRetry(loaded.id, outcome, opts.source ?? "verify");
        } catch {
          // Verification unreachable: fall through and report stored state.
        }
      }
      return getPublicStatus(reference);
    },

    /** Mock-sandbox completion: drives the verified-outcome path with a simulated result. */
    async recordSandboxOutcome(reference: string, status: "succeeded" | "failed" | "cancelled") {
      if (deps.config.provider !== "mock") {
        throw new PaymentServiceError("Sandbox completion is only available with the mock provider.", "not_mock");
      }
      const loaded = await loadPayment(deps.query, { reference });
      if (!loaded) throw new PaymentServiceError("Payment not found.", "not_found");
      return applyOutcomeWithRetry(
        loaded.id,
        {
          status,
          amountPesewas: loaded.amountPesewas,
          currency: loaded.currency,
          providerReference: loaded.ourReference,
          providerTransactionId: `mock-${loaded.id}`,
          channel: "mock",
          feePesewas: 0,
          failureCode: status === "succeeded" ? null : `mock_${status}`,
        },
        "mock",
      );
    },

    getPublicStatus,
  };
}

export type PaymentService = ReturnType<typeof createPaymentService>;

/* ------------------------------------------------------------------ */
/* Default wiring (routes / admin pages).                              */
/* ------------------------------------------------------------------ */

export function buildAdapter(config: PaymentConfig, baseUrl: string): PaymentProviderAdapter | null {
  if (!config.enabled || !config.provider) return null;
  if (config.provider === "mock") {
    return createMockAdapter({ webhookSecret: config.webhookSecret, baseUrl });
  }
  if (!config.secretKey) return null;
  if (config.provider === "paystack" && config.secretKey) {
    return createPaystackAdapter({ secretKey: config.secretKey, webhookSigningSecret: config.webhookSigningSecret });
  }
  if (config.provider === "flutterwave" && config.secretKey && config.webhookSecret) {
    return createFlutterwaveAdapter({
      secretKey: config.secretKey,
      webhookSecret: config.webhookSecret,
      paymentOptions: config.paymentOptions,
    });
  }
  return null;
}

export function defaultPaymentService(): PaymentService {
  const config = paymentConfig();
  const baseUrl = siteUrl();
  return createPaymentService({
    query: { query: (sql, params) => globalQ(sql, params), exec: async () => undefined },
    runTx: (fn) => globalTransaction(fn),
    adapter: buildAdapter(config, baseUrl),
    config,
    baseUrl,
  });
}

export interface AdminPaymentRow extends PaymentRow {
  givingStatus: string;
  category: string;
  donorName: string | null;
  receiptNo: string | null;
}

export async function listRecentPayments(limit = 25): Promise<AdminPaymentRow[]> {
  return globalQ<AdminPaymentRow>(
    `SELECT p.id, p.giving_record_id AS "givingRecordId", p.provider, p.our_reference AS "ourReference",
            p.provider_reference AS "providerReference", p.provider_transaction_id AS "providerTransactionId",
            p.amount_pesewas AS "amountPesewas", p.currency, p.status, p.channel,
            p.failure_code AS "failureCode", p.donor_email AS "donorEmail",
            p.expires_at AS "expiresAt", p.receipt_issued_at AS "receiptIssuedAt", p.created_at AS "createdAt",
            g.status AS "givingStatus", g.category, g.donor_name AS "donorName", g.receipt_no AS "receiptNo"
       FROM payment_transactions p
       JOIN giving_records g ON g.id = p.giving_record_id
      ORDER BY p.created_at DESC
      LIMIT $1`,
    [limit],
  );
}

export function paymentsCsv(rows: AdminPaymentRow[]): string {
  const cell = (value: unknown): string => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = [
    "Our reference", "Provider", "Provider reference", "Date", "Amount (GHS)", "Currency",
    "Category", "Donor", "Channel", "Fee (GHS)", "Payment status", "Ledger status", "Receipt", "Failure code",
  ];
  const lines = rows.map((row) =>
    [
      row.ourReference, row.provider, row.providerReference ?? "", row.createdAt.slice(0, 10),
      (row.amountPesewas / 100).toFixed(2), row.currency, row.category, row.donorName ?? "",
      row.channel ?? "", "", row.status, row.givingStatus, row.receiptNo ?? "", row.failureCode ?? "",
    ].map(cell).join(","),
  );
  return [header.map(cell).join(","), ...lines].join("\r\n");
}
