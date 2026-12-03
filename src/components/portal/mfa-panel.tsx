"use client";

import { useState } from "react";
import { Badge } from "@/components/ui";

/**
 * Two-step verification panel. TOTP enrolment is available to all members;
 * the secret is generated server-side and confirmed with a live code before it
 * is activated (see src/lib/actions/mfa.ts).
 */
export function MfaPanel({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    const response = await fetch("/api/mfa/enrol", { method: "POST" });
    const data = await response.json();
    setSecret(data.secret);
    setUri(data.uri);
    setBusy(false);
    setOpen(true);
  };

  const confirm = async () => {
    setBusy(true);
    const response = await fetch("/api/mfa/enrol", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = await response.json();
    setBusy(false);
    if (data.ok) {
      setMessage("Two-step verification is now on. You will be asked for a code at sign-in.");
      setOpen(false);
    } else {
      setMessage(data.message ?? "That code was not accepted.");
    }
  };

  return (
    <section className="card p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-semibold text-ink">Two-step verification</h2>
        {enabled ? <Badge tone="success">Enabled</Badge> : <Badge>Recommended</Badge>}
      </div>

      {message && <p className="mt-2 text-[12px] text-stone">{message}</p>}

      {!open && !message && (
        <>
          <p className="mt-2 text-[12px] leading-relaxed text-stone">
            Add a second layer of protection with any authenticator app (Google Authenticator,
            Authy, 1Password).
          </p>
          <button type="button" onClick={start} disabled={busy || enabled} className="btn btn-outline btn-sm mt-3">
            {busy ? "Preparing…" : enabled ? "Already enabled" : "Set up two-step verification"}
          </button>
        </>
      )}

      {open && secret && (
        <div className="mt-3 space-y-3">
          <p className="text-[12px] text-stone">Enter this key in your authenticator app:</p>
          <code className="block break-all rounded-lg bg-mist px-3 py-2 text-[12.5px] tracking-[0.12em] text-ink">
            {secret}
          </code>
          {uri && (
            <p className="text-[10.5px] text-stone/60">
              Or use the setup link: <span className="break-all">{uri}</span>
            </p>
          )}
          <label htmlFor="mfa-code" className="field-label">
            6-digit code
          </label>
          <input
            id="mfa-code"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            className="field-input"
            placeholder="000000"
          />
          <div className="flex gap-2">
            <button type="button" onClick={confirm} disabled={busy || code.length !== 6} className="btn btn-primary btn-sm">
              {busy ? "Verifying…" : "Verify & enable"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn btn-outline btn-sm">
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
