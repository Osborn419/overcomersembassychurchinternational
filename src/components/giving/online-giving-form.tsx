"use client";

/**
 * Online giving form. Rendered only when a payment provider is configured
 * (the giving page decides — disabled providers leave no trace here).
 *
 * The browser only collects amount/category/donor details. For Paystack, the
 * server initializes the transaction and returns a short-lived access code;
 * Popup V2 completes it in an overlay without navigating away from OECI.
 * The browser never sees a secret key or collects card/MoMo credentials, and
 * closing the popup is never treated as proof of payment.
 */
import { useState } from "react";
import Script from "next/script";
import Link from "next/link";
import { Notice } from "@/components/ui";

declare global {
  interface Window {
    PaystackPop?: new () => {
      resumeTransaction(accessCode: string): Promise<unknown> | void;
    };
  }
}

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
  const [paystackReady, setPaystackReady] = useState(mode === "mock");
  const [startedReference, setStartedReference] = useState<string | null>(null);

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
      const data = (await response.json()) as {
        ok?: boolean;
        checkoutUrl?: string;
        accessCode?: string | null;
        checkoutMode?: "popup" | "redirect";
        reference?: string;
        message?: string;
      };
      if (!response.ok || !data.ok) {
        setError(data.message ?? "The payment could not be started. Please try again.");
        setBusy(false);
        return;
      }

      if (data.checkoutMode === "popup") {
        if (!data.accessCode || !window.PaystackPop) {
          setError("The secure payment window is not ready. Please refresh the page and try again.");
          setBusy(false);
          return;
        }
        const popup = new window.PaystackPop();
        await Promise.resolve(popup.resumeTransaction(data.accessCode));
        setStartedReference(data.reference ?? null);
        setBusy(false);
        return;
      }

      // Never send donors to a third-party hosted page. Keep only the local
      // mock sandbox redirect for internal QA.
      const isLocalMock =
        typeof data.checkoutUrl === "string" &&
        data.checkoutUrl.startsWith(window.location.origin + "/api/payments/mock/checkout");
      if (isLocalMock) {
        window.location.href = data.checkoutUrl!;
        return;
      }
      setError("This payment provider is not configured for OECI on-page checkout yet. Please use one of the approved Mobile Money accounts below.");
      setBusy(false);
    } catch {
      setError("The payment could not be started. Please check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <>
      {mode !== "mock" && (
        <Script
          src="https://js.paystack.co/v2/inline.js"
          strategy="afterInteractive"
          onReady={() => setPaystackReady(true)}
        />
      )}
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
      {startedReference && (
        <Notice tone="info" title="Payment window closed">
          OECI is checking the payment with the provider. A receipt appears only after server verification.
          <span className="mt-2 block">
            <Link className="font-semibold underline" href={"/giving/result?ref=" + encodeURIComponent(startedReference)}>
              View payment status
            </Link>
          </span>
        </Notice>
      )}
      <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={busy || !paystackReady}>
        {busy ? "Opening secure payment…" : !paystackReady ? "Loading secure checkout…" : mode === "live" ? "Pay securely on this page" : "Test secure checkout"}
      </button>
      <p className="text-[11.5px] leading-relaxed text-muted">
        The secure payment window opens over this page. You approve on your phone or card with the provider.
        OECI never asks for or receives your PIN, OTP or card details. A receipt is issued only after
        the provider confirms the amount and transaction reference.
      </p>
      </form>
    </>
  );
}
