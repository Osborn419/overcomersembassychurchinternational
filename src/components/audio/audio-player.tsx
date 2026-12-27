"use client";

/**
 * Public audio player card.
 *
 * No autoplay, ever: sound starts only when the visitor presses play.
 * Controls are native buttons and a native range slider, so keyboard
 * operation (Tab, Space/Enter, arrow keys on the slider) works without
 * custom key handling. The equalizer and waveform are decorative
 * (`aria-hidden`) and stop entirely under `prefers-reduced-motion`.
 */
import { useEffect, useRef, useState } from "react";
import type { AudioRecording } from "@/lib/audio";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return h > 0 ? `${h}:${mm}:${String(s).padStart(2, "0")}` : `${mm}:${String(s).padStart(2, "0")}`;
}

/** Deterministic decorative waveform heights from the recording id. */
function waveformHeights(id: string, count = 48): number[] {
  let seed = 0;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: count }, () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return 22 + (seed % 68);
  });
}

export function AudioPlayerCard({ recording }: { recording: AudioRecording }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(recording.durationSeconds ?? 0);
  const [error, setError] = useState(false);
  const heights = waveformHeights(recording.id);
  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => setCurrent(audio.currentTime);
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnd = () => setPlaying(false);
    const onError = () => setError(true);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnd);
    audio.addEventListener("error", onError);
    return () => {
      audio.pause();
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnd);
      audio.removeEventListener("error", onError);
    };
  }, []);

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => setError(true));
    else audio.pause();
  }

  function seek(value: number) {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = value;
    setCurrent(value);
  }

  function skip(delta: number) {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    seek(Math.min(duration, Math.max(0, audio.currentTime + delta)));
  }

  const associationLabel =
    recording.association?.type === "sermon"
      ? "Sermon"
      : recording.association?.type === "teaching"
        ? "Teaching"
        : recording.association?.type === "programme"
          ? "Programme"
          : null;

  return (
    <article
      data-testid="audio-card"
      data-audio-slug={recording.slug}
      data-playing={playing ? "true" : "false"}
      className="overflow-hidden rounded-[20px] border border-rule bg-surface shadow-[0_10px_30px_rgba(0,0,0,0.06)]"
    >
      <style>{`
        @keyframes oeci-eq { 0%,100% { transform: scaleY(0.35);} 50% { transform: scaleY(1);} }
        .oeci-eq-bar { transform-origin: bottom; animation: oeci-eq 0.9s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .oeci-eq-bar { animation: none; transform: scaleY(0.7); }
        }
      `}</style>
      <div className="flex gap-4 p-5 pb-0 sm:gap-5">
        {recording.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={recording.coverUrl}
            alt=""
            loading="lazy"
            className="h-20 w-20 shrink-0 rounded-[14px] border border-rule object-cover sm:h-24 sm:w-24"
          />
        ) : (
          <div
            aria-hidden
            className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[14px] border border-[color:var(--t-band-rule)] bg-[radial-gradient(120%_120%_at_30%_20%,var(--t-band-soft)_0%,var(--t-band)_80%)] text-[color:var(--t-band-accent)] sm:h-24 sm:w-24"
          >
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <path d="M9 18V5l10-2v13" strokeLinejoin="round" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="16" cy="16" r="3" />
            </svg>
          </div>
        )}
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--t-accent)]">
            {recording.category}
            {recording.recordedOn ? ` · ${recording.recordedOn}` : ""}
          </p>
          <h3 className="mt-1.5 font-display text-[1.15rem] leading-snug text-fg">{recording.title}</h3>
          {recording.speaker && (
            <p className="mt-1 text-[12.5px] text-muted">{recording.speaker}</p>
          )}
          {recording.description && (
            <p className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-fg-soft">
              {recording.description}
            </p>
          )}
          {recording.association && associationLabel && (
            <a
              href={recording.association.href}
              className="mt-2 inline-block text-[12px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/40 underline-offset-4 hover:decoration-[color:var(--t-accent)]"
            >
              {associationLabel}: {recording.association.title}
            </a>
          )}
        </div>
      </div>

      {/* Decorative waveform with progress fill */}
      <div aria-hidden className="relative mx-5 mt-4 h-12">
        <div className="absolute inset-0 flex items-end gap-[2px]">
          {heights.map((h, i) => (
            <span key={i} className="flex-1 rounded-full bg-[color:var(--t-accent)]/25" style={{ height: `${h}%` }} />
          ))}
        </div>
        <div
          className="absolute inset-0 flex items-end gap-[2px]"
          style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }}
        >
          {heights.map((h, i) => (
            <span key={i} className="flex-1 rounded-full bg-[color:var(--t-accent)]" style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3 px-5 pb-5 pt-3">
        <button
          type="button"
          onClick={() => skip(-15)}
          disabled={!duration}
          aria-label="Back 15 seconds"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rule text-[11px] font-semibold text-fg transition-colors hover:border-[color:var(--t-accent)] disabled:opacity-40"
        >
          −15
        </button>
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? `Pause ${recording.title}` : `Play ${recording.title}`}
          aria-pressed={playing}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[color:var(--t-accent)] text-[color:var(--t-accent-fg)] shadow-[0_8px_20px_rgba(0,0,0,0.18)] transition-transform hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--t-accent)] focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:hover:scale-100"
        >
          {playing ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M8 5.5v13l11-6.5-11-6.5Z" />
            </svg>
          )}
        </button>
        <button
          type="button"
          onClick={() => skip(15)}
          disabled={!duration}
          aria-label="Forward 15 seconds"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rule text-[11px] font-semibold text-fg transition-colors hover:border-[color:var(--t-accent)] disabled:opacity-40"
        >
          +15
        </button>

        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(current, duration || 0)}
            onChange={(event) => seek(Number(event.target.value))}
            disabled={!duration}
            aria-label={`Seek through ${recording.title}`}
            aria-valuetext={`${formatTime(current)} of ${formatTime(duration)}`}
            className="w-full accent-[var(--t-accent)]"
          />
          <div className="mt-0.5 flex items-center justify-between text-[11px] tabular-nums text-muted">
            <span>{formatTime(current)}</span>
            <span aria-hidden className="flex h-3.5 items-end gap-[2px]">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={`w-[3px] rounded-full bg-[color:var(--t-accent)] ${playing ? "oeci-eq-bar" : ""}`}
                  style={{ height: "100%", animationDelay: `${i * 0.13}s`, transform: playing ? undefined : "scaleY(0.35)", transformOrigin: "bottom" }}
                />
              ))}
            </span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="px-5 pb-4 text-[12px] text-danger-fg">
          This recording could not be played. Please check your connection and try again.
        </p>
      )}
      {recording.audioUrl && (
        <audio ref={audioRef} src={recording.audioUrl} preload="metadata" className="hidden" />
      )}
    </article>
  );
}
