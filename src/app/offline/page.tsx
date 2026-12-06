import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "You are offline",
  description: "Reconnect to continue using Overcomers Embassy Church International.",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-ink px-6 py-20">
      <div className="max-w-md text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full border border-gold/40">
          <svg viewBox="0 0 24 24" className="h-7 w-7 text-gold" fill="none" stroke="currentColor" strokeWidth={1.5}>
            <path d="M3 8.5a15 15 0 0 1 18 0M6 12.5a10 10 0 0 1 12 0M9 16.5a5 5 0 0 1 6 0" strokeLinecap="round" />
            <circle cx="12" cy="20" r="1" fill="currentColor" stroke="none" />
          </svg>
        </div>
        <p className="eyebrow text-gold">Offline</p>
        <h1 className="mt-2 font-display text-3xl text-white">You are not connected</h1>
        <p className="mt-3 text-[13.5px] leading-relaxed text-white/70">
          The connection dropped. Your place is saved — pages you have already visited stay available,
          and everything else returns as soon as you reconnect.
        </p>
        <Link href="/" className="btn btn-primary mt-6 inline-flex">
          Try again
        </Link>
        <p className="mt-6 text-[11px] uppercase tracking-[0.16em] text-white/60">We are on top</p>
      </div>
    </main>
  );
}
