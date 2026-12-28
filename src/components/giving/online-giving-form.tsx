"use client";

/**
 * Online giving form. Rendered only when a payment provider is configured
 * (the giving page decides — disabled providers leave no trace here).
 *
 * The browser only collects amount/category/donor details and follows the
 * checkout URL the server returns. It never sees a provider key, never
 * collects card/MoMo credentials, and its "success" means nothing until the
 * server verifies the payment (see the result page).
 */
import { useState } from "react";
import { Notice } from "@/components/ui";

interface CategoryOption {
  value: string;
  label: string;
}

export function OnlineGivingForm({
  categories,
  mode,
}: {
  categories: CategoryOption[];
  mode: "test" | "live" | "mock";
}) {
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState(categories[0]?.value ?? "tithe");
  const [donorName, setDonorName] = useState("");
  const [donorEmail, setDonorEmail] = useState("");
  const [donorPhone, setDonorPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/payments/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount, category, donorName, donorEmail, donorPhone }),
      });
      const data = (await response.json()) as { ok?: boolean; checkoutUrl?: string; message?: string };
      if (!response.ok || !data.ok || !data.checkoutUrl) {
        setError(data.message ?? "The payment could not be started. Please try again.");
        setBusy(false);
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      setError("The payment could not be started. Please check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-5" aria-busy={busy || undefined}>
      {mode !== "live" && (
        <Notice tone="warning" title="Test mode — sandbox">
          This checkout is a sandbox for testing. No real payment is taken and no real money moves.
        </Notice>
      )}
      {error && (
        <Notice tone="error" title="Payment not started">
          {error}
        </Notice>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-[12px] font-medium text-muted">
          Amount (GH₵)
          <input
            required
            inputMode="decimal"
            name="amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 150"
            className="field-input mt-1"
            autoComplete="off"
          />
        </label>
        <label className="text-[12px] font-medium text-muted">
          Giving category
          <select
            name="category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="field-input mt-1"
          >
            {categories.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[12px] font-medium text-muted">
          Your name <span className="text-muted">(optional)</span>
          <input
            name="donorName"
            value={donorName}
            onChange={(e) => setDonorName(e.target.value)}
            className="field-input mt-1"
            autoComplete="name"
            maxLength={120}
          />
        </label>
        <label className="text-[12px] font-medium text-muted">
          Phone <span className="text-muted">(optional)</span>
          <input
            name="donorPhone"
            type="tel"
            value={donorPhone}
            onChange={(e) => setDonorPhone(e.target.value)}
            className="field-input mt-1"
            autoComplete="tel"
            maxLength={40}
          />
        </label>
        <label className="text-[12px] font-medium text-muted sm:col-span-2">
          Email for your receipt <span className="text-muted">(optional — your receipt is always on the result page)</span>
          <input
            name="donorEmail"
            type="email"
            value={donorEmail}
            onChange={(e) => setDonorEmail(e.target.value)}
            className="field-input mt-1"
            autoComplete="email"
            maxLength={254}
          />
        </label>
      </div>
      <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={busy}>
        {busy ? "Starting payment…" : mode === "live" ? "Continue to secure payment" : "Continue to sandbox payment"}
      </button>
      <p className="text-[11.5px] leading-relaxed text-muted">
        You will approve the payment on your phone or card with the payment provider.
        This site never sees your PIN, OTP or card details. Your receipt is issued only
        after the payment is verified — keep the reference on the result page.
      </p>
    </form>
  );
}
