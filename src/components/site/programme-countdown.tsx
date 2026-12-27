"use client";

/**
 * Live programme countdown.
 *
 * Ticks once a second from the programme's real start instant. Africa/Accra
 * instants are absolute (`starts_at` timestamptz / ISO), so the arithmetic is
 * timezone-correct for every viewer. The server passes its own `now` so the
 * first paint already shows the right numbers instead of a flash of zeros.
 * When the state flips (upcoming → live → completed) the change is announced
 * once via a visually-hidden live region; the ticking numbers themselves are
 * aria-hidden so screen readers are not spammed every second.
 *
 * Never rendered without a valid start time — see `hasValidStart`.
 */
import { useEffect, useRef, useState } from "react";
import {
  computeCountdown,
  countdownLabel,
  pad2,
  type CountdownState,
} from "@/lib/countdown";

export function ProgrammeCountdown({
  title,
  startsAt,
  endsAt,
  serverNow,
  compact = false,
}: {
  title: string;
  startsAt: string;
  endsAt?: string | null;
  /** Server render instant (ISO), to avoid hydration mismatch. */
  serverNow?: string;
  compact?: boolean;
}) {
  const [nowMs, setNowMs] = useState<number>(() =>
    serverNow ? Date.parse(serverNow) || Date.now() : Date.now(),
  );
  const [announced, setAnnounced] = useState<CountdownState | null>(null);
  const timer = useRef<number | null>(null);

  const parts = computeCountdown({ startsAt, endsAt, now: nowMs });

  useEffect(() => {
    setNowMs(Date.now());
    timer.current = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    };
  }, []);

  useEffect(() => {
    if (announced !== null && announced !== parts.state) setAnnounced(parts.state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts.state]);

  if (parts.state === "unscheduled") return null;

  const label = countdownLabel({ title, startsAt, endsAt, now: nowMs });
  const cells: { value: string; unit: string }[] =
    parts.state === "upcoming"
      ? [
          { value: String(parts.days), unit: parts.days === 1 ? "day" : "days" },
          { value: pad2(parts.hours), unit: "hours" },
          { value: pad2(parts.minutes), unit: "minutes" },
          { value: pad2(parts.seconds), unit: "seconds" },
        ]
      : [];

  return (
    <div data-testid="programme-countdown" data-countdown-state={parts.state}>
      <p className="sr-only" role="status" aria-live="polite">
        {announced ? label : ""}
      </p>
      {parts.state === "live" && (
        <p
          className={`inline-flex items-center gap-2 rounded-full border border-[color:var(--t-accent)]/50 bg-[color:var(--t-accent)]/12 font-semibold text-[color:var(--t-accent)] ${
            compact ? "px-3 py-1 text-[11px]" : "px-3.5 py-1.5 text-[12px]"
          }`}
          aria-label={label}
        >
          <span aria-hidden className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
          </span>
          Happening now{parts.msUntilEnd > 0 ? " — join us" : ""}
        </p>
      )}
      {parts.state === "completed" && (
        <p
          className={`inline-flex items-center rounded-full border border-rule bg-subtle font-semibold text-muted ${
            compact ? "px-3 py-1 text-[11px]" : "px-3.5 py-1.5 text-[12px]"
          }`}
          aria-label={label}
        >
          Programme ended
        </p>
      )}
      {parts.state === "upcoming" && (
        <div aria-label={label} role="timer">
          <dl
            aria-hidden
            className={`flex ${compact ? "gap-1.5" : "gap-2 sm:gap-2.5"}`}
          >
            {cells.map((cell) => (
              <div
                key={cell.unit}
                className={`flex flex-col items-center rounded-[12px] border border-rule bg-surface text-center ${
                  compact ? "min-w-[3.1rem] px-2 py-1.5" : "min-w-[4rem] px-2.5 py-2 sm:min-w-[4.5rem] sm:py-2.5"
                }`}
              >
                <dd
                  className={`font-display font-medium tabular-nums text-fg ${
                    compact ? "text-lg leading-none" : "text-2xl leading-none"
                  }`}
                >
                  {cell.value}
                </dd>
                <dt className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {cell.unit}
                </dt>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
            Until {title} · Africa/Accra time
          </p>
        </div>
      )}
    </div>
  );
}
