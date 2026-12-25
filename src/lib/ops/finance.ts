/**
 * Giving records and reconciliation.
 *
 * The church currently receives Mobile Money transfers by hand and confirms them
 * by looking at the MTN statement. Nothing here accepts a payment: this is the
 * ledger the finance officer keeps, with the references needed to trace a record
 * back to a real transfer.
 *
 * Two honesty rules are built into the types:
 *   • A record only reads as **verified** when a person with finance permission
 *     verified it against a real statement line. A direct MoMo transfer typed in
 *     by hand is `recorded`, never `verified`.
 *   • Provider (card / hosted checkout) records only arrive through a signed
 *     webhook. `providerStatus()` reports the integration as unconfigured until a
 *     merchant account exists, so the UI cannot imply online giving is open.
 *
 * Amounts are integer pesewas. Floating-point money is how churches lose cedis.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { q } from "@/lib/db";

export const GIVING_CATEGORIES = [
  { value: "tithe", label: "Tithe" },
  { value: "offering", label: "Offering" },
  { value: "seed", label: "Seed" },
  { value: "building", label: "Building fund" },
  { value: "welfare", label: "Welfare" },
  { value: "missions", label: "Missions" },
  { value: "other", label: "Other" },
] as const;

export const PAYMENT_METHODS = [
  { value: "momo", label: "Mobile Money (recorded by hand)" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "provider", label: "Online provider" },
] as const;

export type GivingCategory = (typeof GIVING_CATEGORIES)[number]["value"];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];
export type GivingStatus = "recorded" | "pending" | "verified" | "failed";

export type GivingRecord = {
  id: string;
  donorName: string | null;
  donorPhone: string | null;
  method: PaymentMethod;
  channelRef: string | null;
  amountPesewas: number;
  currency: string;
  category: GivingCategory;
  transactionRef: string | null;
  paidOn: string;
  status: GivingStatus;
  verifiedAt: string | null;
  receiptNo: string | null;
  note: string | null;
  createdAt: string;
};

export function categoryLabel(value: string): string {
  return GIVING_CATEGORIES.find((entry) => entry.value === value)?.label ?? "Other";
}

export function methodLabel(value: string): string {
  return PAYMENT_METHODS.find((entry) => entry.value === value)?.label ?? "Other";
}

/** "GH₵1,250.00" — grouped, always two decimals. */
export function formatGhs(pesewas: number): string {
  const sign = pesewas < 0 ? "-" : "";
  const value = Math.abs(Math.trunc(pesewas));
  const cedis = Math.floor(value / 100).toLocaleString("en-GH");
  return `${sign}GH₵${cedis}.${String(value % 100).padStart(2, "0")}`;
}

/**
 * Accepts "150", "150.5", "1,250.50". Returns pesewas, or an error string.
 * Rejects more than two decimal places instead of rounding someone's money.
 */
export function parseAmountToPesewas(input: string): { pesewas: number } | { error: string } {
  const cleaned = input.replace(/,/g, "").replace(/^GH[₵S]?\s*/i, "").trim();
  if (!cleaned) return { error: "Enter the amount received." };
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return { error: "Use a figure like 150 or 150.50." };
  const [whole, fraction = ""] = cleaned.split(".");
  const pesewas = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(pesewas)) return { error: "That amount is too large." };
  if (pesewas <= 0) return { error: "The amount must be more than zero." };
  if (pesewas > 100_000_000) return { error: "That looks like a typo — check the amount." };
  return { pesewas };
}

/**
 * A hand-recorded MoMo transfer is *not* verified money, even when it is later
 * reconciled by an officer — verification is a separate, audited step that sets
 * `status`. This answers "can the interface show a tick?".
 */
export function showsVerifiedBadge(record: Pick<GivingRecord, "status">): boolean {
  return record.status === "verified";
}

/** Receipts are stable and traceable: OECI-20261224-0007. */
export function receiptNumber(paidOn: string, sequence: number): string {
  return `OECI-${paidOn.replace(/-/g, "")}-${String(sequence).padStart(4, "0")}`;
}

export type GivingInput = {
  donorName?: string | null;
  donorPhone?: string | null;
  method: string;
  amount: string;
  category: string;
  paidOn: string;
  transactionRef?: string | null;
  note?: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateGivingInput(input: GivingInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const amount = parseAmountToPesewas(input.amount);
  if ("error" in amount) errors.amount = amount.error;
  if (!PAYMENT_METHODS.some((entry) => entry.value === input.method)) errors.method = "Choose how it was received.";
  if (!GIVING_CATEGORIES.some((entry) => entry.value === input.category)) errors.category = "Choose a category.";
  if (!ISO_DATE.test(input.paidOn)) errors.paidOn = "Choose the date the money arrived.";
  const ref = input.transactionRef?.trim() ?? "";
  if (input.method === "momo" && ref.length < 4) {
    errors.transactionRef = "Record the Mobile Money transaction reference for reconciliation.";
  }
  if (input.method === "provider") {
    errors.method = "Online provider records arrive through the payment provider, not by hand.";
  }
  if (input.donorName && input.donorName.trim().length > 120) errors.donorName = "Keep the name under 120 characters.";
  return errors;
}

export function summariseGiving(rows: Pick<GivingRecord, "amountPesewas" | "category" | "method" | "status">[]) {
  const byCategory = new Map<string, number>();
  const byMethod = new Map<string, number>();
  let total = 0;
  let verified = 0;
  for (const row of rows) {
    total += row.amountPesewas;
    if (row.status === "verified") verified += row.amountPesewas;
    byCategory.set(row.category, (byCategory.get(row.category) ?? 0) + row.amountPesewas);
    byMethod.set(row.method, (byMethod.get(row.method) ?? 0) + row.amountPesewas);
  }
  return {
    total,
    verified,
    unverified: total - verified,
    count: rows.length,
    byCategory: [...byCategory.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    byMethod: [...byMethod.entries()].map(([method, amount]) => ({ method, amount })).sort((a, b) => b.amount - a.amount),
  };
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Finance export. Donor details are included because the treasurer needs them to
 * reconcile, which is why the route serving this is finance-permission only and
 * writes an audit entry.
 */
export function givingCsv(rows: GivingRecord[]): string {
  const header = [
    "Receipt",
    "Date",
    "Amount (GHS)",
    "Category",
    "Method",
    "Transaction reference",
    "Donor",
    "Phone",
    "Status",
    "Verified on",
    "Note",
  ];
  const lines = rows.map((row) =>
    [
      row.receiptNo ?? "",
      row.paidOn,
      (row.amountPesewas / 100).toFixed(2),
      categoryLabel(row.category),
      methodLabel(row.method),
      row.transactionRef ?? "",
      row.donorName ?? "",
      row.donorPhone ?? "",
      row.status,
      row.verifiedAt ? row.verifiedAt.slice(0, 10) : "",
      row.note ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.map(csvCell).join(","), ...lines].join("\r\n");
}

const SELECT = `SELECT id, donor_name AS "donorName", donor_phone AS "donorPhone", method,
       channel_ref AS "channelRef", amount_pesewas AS "amountPesewas", currency, category,
       transaction_ref AS "transactionRef", to_char(paid_on, 'YYYY-MM-DD') AS "paidOn",
       status, verified_at AS "verifiedAt", receipt_no AS "receiptNo", note,
       created_at AS "createdAt"
  FROM giving_records`;

export async function listGiving(from: string, to: string, method?: string): Promise<GivingRecord[]> {
  return q<GivingRecord>(
    `${SELECT}
      WHERE paid_on BETWEEN $1::date AND $2::date
        AND ($3::text IS NULL OR method = $3)
      ORDER BY paid_on DESC, created_at DESC`,
    [from, to, method ?? null],
  );
}

export async function pendingGivingCount(): Promise<number> {
  const rows = await q<{ count: number }>(`SELECT COUNT(*)::int AS count FROM giving_records WHERE status <> 'verified'`);
  return rows[0]?.count ?? 0;
}

/* ------------------------------------------------------------------ */
/* Provider adapter — no credentials, no live checkout.                */
/* ------------------------------------------------------------------ */

export type ProviderStatus = {
  configured: boolean;
  reason: string;
  /** Never true in this release: the church has no merchant account yet. */
  liveCheckoutEnabled: false;
};

/**
 * Reported to the admin screen and the public giving page. The church has not
 * supplied a merchant account, so the honest answer is "not configured" and the
 * public page keeps its "no online payment" copy.
 */
export function providerStatus(env: Record<string, string | undefined> = process.env): ProviderStatus {
  const configured = Boolean(env.GIVING_PROVIDER_KEY && env.GIVING_WEBHOOK_SECRET);
  return {
    configured,
    reason: configured
      ? "Provider keys are present, but live checkout stays disabled until the church approves it."
      : "No merchant account has been supplied, so online payment is not offered.",
    liveCheckoutEnabled: false,
  };
}

/**
 * Signature check for the future webhook. HMAC-SHA256 over `${timestamp}.${body}`
 * with a constant-time comparison, and a five-minute window to blunt replays.
 * Tested with a locally generated secret; no real provider is called.
 */
export function verifyWebhookSignature(input: {
  secret: string;
  body: string;
  signature: string;
  timestamp: number;
  now?: number;
  toleranceSeconds?: number;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.secret) return { ok: false, reason: "No webhook secret configured." };
  const tolerance = input.toleranceSeconds ?? 300;
  const now = input.now ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(input.timestamp) || Math.abs(now - input.timestamp) > tolerance) {
    return { ok: false, reason: "Timestamp outside the accepted window." };
  }
  const expected = createHmac("sha256", input.secret).update(`${input.timestamp}.${input.body}`).digest("hex");
  const given = input.signature.trim().toLowerCase().replace(/^sha256=/, "");
  if (given.length !== expected.length) return { ok: false, reason: "Signature mismatch." };
  const matches = timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(given, "utf8"));
  return matches ? { ok: true } : { ok: false, reason: "Signature mismatch." };
}

/** Idempotency: one provider transaction reference may only produce one record. */
export async function recordExistsForRef(reference: string): Promise<boolean> {
  const rows = await q<{ id: string }>(
    `SELECT id FROM giving_records WHERE transaction_ref = $1 LIMIT 1`,
    [reference],
  );
  return rows.length > 0;
}
