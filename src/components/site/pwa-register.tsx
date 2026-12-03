"use client";

import { useEffect, useState } from "react";

/**
 * Registers the service worker and surfaces an install prompt for the PWA.
 * The app remains fully usable without installation.
 */
export function PwaRegister() {
  const [promptEvent, setPromptEvent] = useState<any>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    try {
      setDismissed(localStorage.getItem("oeci:install-dismissed") === "1");
    } catch {
      setDismissed(true);
    }
    const handler = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!promptEvent || dismissed) return null;

  return (
    <div className="no-print fixed inset-x-3 bottom-3 z-40 mx-auto max-w-md rounded-2xl border border-white/10 bg-ink p-4 text-white shadow-2xl sm:left-auto sm:right-4">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <p className="text-sm font-semibold">Install the Embassy app</p>
          <p className="mt-0.5 text-xs text-white/60">
            Quick access to teachings, quizzes and announcements — even on a slow connection.
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss install prompt"
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem("oeci:install-dismissed", "1");
            } catch {}
          }}
          className="text-white/50 hover:text-white"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        className="btn btn-primary btn-sm mt-3 w-full"
        onClick={async () => {
          const event = promptEvent as any;
          event?.prompt?.();
          setDismissed(true);
        }}
      >
        Install
      </button>
    </div>
  );
}
