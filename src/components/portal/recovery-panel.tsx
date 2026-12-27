"use client";

import { useState } from "react";
import { Notice } from "@/components/ui";

/**
 * Owner recovery-code panel.
 *
 * Storage discipline — the reason this component is written the way it is:
 *   • Codes live in React state only. They are never written to
 *     localStorage, sessionStorage, IndexedDB, a cookie, or the URL.
 *   • They are never sent to analytics or a logger; the server action returns
 *     them once and the audit log records only the count.
 *   • Closing the panel discards them from state, and they cannot be
 *     re-fetched — the database stores hashes only, so there is nothing to
 *     retrieve on a later request.
 */
export function RecoveryPanel({
  remaining,
  total,
  isOwner,
}: {
  remaining: number;
  total: number;
  isOwner: boolean;
}) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmedSaved, setConfirmedSaved] = useState(false);

  if (!isOwner) return null;

  const generate = async (replace: boolean) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    setCodes(null);
    setConfirmedSaved(false);

    try {
      const { generateOwnerRecoveryCodes } = await import("@/lib/actions/owner-security");
      const result = await generateOwnerRecoveryCodes();
      if (!result.ok || !result.codes) {
        setError(result.message ?? "Could not generate recovery codes.");
        return;
      }
      setCodes(result.codes);
      setMessage(
        replace
          ? "New codes generated. Every previous code has been revoked."
          : "Recovery codes generated.",
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    // Discard from state; the plaintext is not recoverable afterwards.
    setCodes(null);
  };

  const download = () => {
    if (!codes) return;
    const text = [
      "Overcomers Embassy Church International",
      "Owner recovery codes",
      "",
      "Each code works once. Store this file somewhere safe and offline.",
      "Generating new codes revokes every code on this list.",
      "",
      ...codes.map((code, index) => `${String(index + 1).padStart(2, "0")}. ${code}`),
    ].join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "oeci-owner-recovery-codes.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card mt-5 p-6 sm:p-8">
      <h2 className="font-display text-lg text-fg">Recovery codes</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        If you lose your authenticator, a recovery code is the only way back in. Each code works
        once. Keep them offline and separate from your phone.
      </p>

      <p className="mt-3 text-[12.5px] text-muted">
        <strong className={remaining === 0 ? "text-fg" : "text-fg"}>{remaining}</strong> of {total}{" "}
        codes unused.
        {remaining === 0 && (
          <span className="text-danger-fg"> No usable codes remain — generate a new batch.</span>
        )}
      </p>

      {message && (
        <div className="mt-4">
          <Notice tone="success">{message}</Notice>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      {codes ? (
        <div className="mt-5">
          <Notice tone="warning" title="Save these now — they are shown only once">
            These codes cannot be displayed again. The server stores only hashes, so a later visit
            will not reveal them. Download or write them down before continuing.
          </Notice>

          <ol className="mt-4 grid grid-cols-1 gap-1.5 rounded-lg border border-rule bg-surface p-4 font-mono text-[13px] tracking-wider sm:grid-cols-2">
            {codes.map((code) => (
              <li key={code} className="text-fg">
                {code}
              </li>
            ))}
          </ol>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-secondary" onClick={download}>
              Download as text file
            </button>
            <label className="flex items-center gap-2 text-[12.5px] text-muted">
              <input
                type="checkbox"
                checked={confirmedSaved}
                onChange={(event) => setConfirmedSaved(event.target.checked)}
              />
              I have saved these codes somewhere safe
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!confirmedSaved}
              onClick={dismiss}
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => generate(remaining > 0)}
          >
            {busy ? "Generating…" : remaining > 0 ? "Replace all codes" : "Generate codes"}
          </button>
          {remaining > 0 && (
            <p className="self-center text-[12px] text-muted">
              Replacing revokes every existing code immediately.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
