"use client";

import { useEffect, useRef, useState } from "react";
import { markTeachingProgress } from "@/lib/academy/actions";

/**
 * Tracks how far down the teaching the member has read (throttled to 30s) and
 * marks the teaching complete at 90%. Purely a reading aid — it awards no score.
 */
export function ReadingProgress({ teachingId }: { teachingId: string }) {
  const [percent, setPercent] = useState(0);
  const lastSent = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - window.innerHeight;
      const value = scrollable <= 0 ? 100 : Math.round((window.scrollY / scrollable) * 100);
      const clamped = Math.max(0, Math.min(100, value));
      setPercent(clamped);
      const now = Date.now();
      if (clamped >= 90 || now - lastSent.current > 30_000) {
        if (clamped > 10) {
          lastSent.current = now;
          void markTeachingProgress(teachingId, clamped).catch(() => undefined);
        }
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, [teachingId]);

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-[11.5px] text-stone">
        <span>Reading position</span>
        <span className="font-semibold text-ink">{percent}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-line/60">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[var(--color-gold-deep)] to-[var(--color-gold)] transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
