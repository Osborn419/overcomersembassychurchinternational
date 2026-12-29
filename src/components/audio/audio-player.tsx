"use client";

/**
 * Public audio player card.
 *
 * No autoplay, ever: sound starts only when the visitor presses play. Controls
 * are native buttons and a native range slider, so keyboard operation works
 * without custom key handling. The canvas is driven by a real Web Audio
 * AnalyserNode; it is decorative to assistive technology and freezes when the
 * recording is paused. Reduced-motion users get one static spectrum, not an
 * animation loop.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AudioRecording } from "@/lib/audio";
import {
  createAnalyserGraph,
  readSpectrum,
  shouldAnimateVisualiser,
  VISUALISER_BAR_COUNT,
} from "@/components/audio/visualiser";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return h > 0 ? `${h}:${mm}:${String(s).padStart(2, "0")}` : `${mm}:${String(s).padStart(2, "0")}`;
}

type AudioContextWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

/** Adapt legacy URL-only audio and freshly uploaded admin files to the shared player. */
export function AudioPlayerForUrl({
  audioUrl,
  title,
  id = "audio-preview",
  slug = "audio-preview",
  description = null,
  speaker = null,
  recordedOn = null,
  durationSeconds = null,
  coverUrl = null,
  audioAssetId = null,
  coverAssetId = null,
  category = "audio",
}: {
  audioUrl: string;
  title: string;
  id?: string;
  slug?: string;
  description?: string | null;
  speaker?: string | null;
  recordedOn?: string | null;
  durationSeconds?: number | null;
  coverUrl?: string | null;
  audioAssetId?: string | null;
  coverAssetId?: string | null;
  category?: string;
}) {
  return (
    <AudioPlayerCard
      recording={{
        id,
        slug,
        title,
        description,
        speaker,
        recordedOn,
        category,
        audioUrl,
        audioAssetId,
        coverUrl,
        coverAssetId,
        durationSeconds,
        isPublished: true,
        sortOrder: 0,
        association: null,
      }}
    />
  );
}

export function AudioPlayerCard({ recording }: { recording: AudioRecording }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const frameRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const reducedMotionRef = useRef(false);
  const reducedFrameDrawnRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(recording.durationSeconds ?? 0);
  const [error, setError] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [visualiserReady, setVisualiserReady] = useState(false);
  const [visualiserAvailable, setVisualiserAvailable] = useState(true);
  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  progressRef.current = progress;

  /* Draw from the analyser, or from a flat idle spectrum before play. The
     canvas is resized in device pixels without changing its CSS layout. */
  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;
    const bounds = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const spectrum = analyserRef.current
      ? readSpectrum(analyserRef.current)
      : Array.from({ length: VISUALISER_BAR_COUNT }, () => 0);
    const gap = 2;
    const barWidth = Math.max(1, (width - gap * (spectrum.length - 1)) / spectrum.length);
    const color = window.getComputedStyle(canvas).color || "#c8a45c";
    context.fillStyle = color;
    spectrum.forEach((value, index) => {
      const barHeight = Math.max(2, value * height);
      const x = index * (barWidth + gap);
      context.globalAlpha = index / spectrum.length * 100 <= progressRef.current ? 1 : 0.25;
      context.fillRect(x, height - barHeight, barWidth, barHeight);
    });
    context.globalAlpha = 1;
  }, []);

  /* Keep the media query in a ref as well as state: an already scheduled RAF
     callback must not animate after the preference changes. */
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      reducedMotionRef.current = query.matches;
      setReducedMotion(query.matches);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      setCurrent(audio.currentTime);
      /* Reduced motion gets one useful spectrum frame after audio data arrives,
         then remains static until a deliberate seek or playback-state change. */
      if (
        reducedMotionRef.current &&
        analyserRef.current &&
        !audio.paused &&
        !reducedFrameDrawnRef.current
      ) {
        reducedFrameDrawnRef.current = true;
        drawCanvas();
      }
    };
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
      setCurrent(audio.currentTime);
    };
    const onPlay = () => {
      reducedFrameDrawnRef.current = false;
      setError(false);
      setPlaying(true);
    };
    const onPause = () => setPlaying(false);
    const onEnd = () => {
      setPlaying(false);
      setCurrent(audio.duration);
    };
    const onError = () => {
      setPlaying(false);
      setError(true);
    };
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
  }, [recording.audioUrl, drawCanvas]);

  /* A single RAF loop per playing card. Pausing cancels it; reduced motion
     draws one frame and never schedules another. */
  useEffect(() => {
    let cancelled = false;
    const animate = () => {
      if (cancelled) return;
      drawCanvas();
      if (shouldAnimateVisualiser(playing, reducedMotionRef.current)) {
        frameRef.current = window.requestAnimationFrame(animate);
      }
    };
    drawCanvas();
    if (shouldAnimateVisualiser(playing, reducedMotion)) {
      frameRef.current = window.requestAnimationFrame(animate);
    }
    return () => {
      cancelled = true;
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [playing, reducedMotion, visualiserReady, drawCanvas]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", drawCanvas);
      return () => window.removeEventListener("resize", drawCanvas);
    }
    const observer = new ResizeObserver(() => drawCanvas());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [drawCanvas]);

  /* The graph belongs to this audio element and is disposed with the card. */
  useEffect(() => {
    return () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      sourceRef.current?.disconnect();
      analyserRef.current?.disconnect();
      const context = contextRef.current;
      contextRef.current = null;
      sourceRef.current = null;
      analyserRef.current = null;
      if (context && context.state !== "closed") void context.close().catch(() => undefined);
    };
  }, []);

  async function prepareVisualiser(audio: HTMLAudioElement): Promise<void> {
    const AudioContextClass =
      window.AudioContext ?? (window as AudioContextWindow).webkitAudioContext;
    if (!AudioContextClass) throw new Error("Web Audio is not supported");
    if (!contextRef.current) contextRef.current = new AudioContextClass();
    const context = contextRef.current;
    if (context.state === "closed") throw new Error("The audio context is closed");

    if (!sourceRef.current || !analyserRef.current) {
      const { source, analyser } = createAnalyserGraph(context, audio);
      sourceRef.current = source;
      analyserRef.current = analyser;
    }
    /* resume() is called in the click handler's synchronous turn, before the
       first await, which is what mobile browser autoplay policies require. */
    await context.resume();
    setVisualiserReady(true);
    setVisualiserAvailable(true);
  }

  function start(audio: HTMLAudioElement) {
    setError(false);
    /* Start both operations in the user gesture. A visualiser failure must not
       prevent the recording itself from playing. */
    void prepareVisualiser(audio).catch(() => setVisualiserAvailable(false));
    void audio.play().catch(() => setError(true));
  }

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) start(audio);
    else audio.pause();
  }

  function seek(value: number) {
    const audio = audioRef.current;
    if (!audio) return;
    const next = Math.min(duration || value, Math.max(0, value));
    audio.currentTime = next;
    setCurrent(next);
    progressRef.current = duration > 0 ? Math.min(100, (next / duration) * 100) : 0;
    drawCanvas();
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
      <div className="flex gap-4 p-5 pb-0 sm:gap-5">
        {recording.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={recording.coverUrl}
            alt=""
            loading="lazy"
            className="h-16 w-16 shrink-0 rounded-[14px] border border-rule object-cover sm:h-24 sm:w-24"
          />
        ) : (
          <div
            aria-hidden
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[14px] border border-[color:var(--t-band-rule)] bg-[radial-gradient(120%_120%_at_30%_20%,var(--t-band-soft)_0%,var(--t-band)_80%)] text-[color:var(--t-band-accent)] sm:h-24 sm:w-24"
          >
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <path d="M9 18V5l10-2v13" strokeLinejoin="round" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="16" cy="16" r="3" />
            </svg>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--t-accent)]">
            {recording.category}
            {recording.recordedOn ? ` · ${recording.recordedOn}` : ""}
          </p>
          <h3 className="mt-1.5 font-display text-[1.15rem] leading-snug text-fg">{recording.title}</h3>
          {recording.speaker && <p className="mt-1 text-[12.5px] text-muted">{recording.speaker}</p>}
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

      <div className="mx-5 mt-4" data-testid="audio-visualiser-wrap">
        <canvas
          ref={canvasRef}
          aria-hidden
          data-testid="audio-visualiser"
          data-analyser={visualiserReady && visualiserAvailable ? "ready" : visualiserAvailable ? "starting" : "unavailable"}
          data-reduced-motion={reducedMotion ? "true" : "false"}
          className="block h-12 w-full text-[color:var(--t-accent)]"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 px-5 pb-5 pt-3">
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

        <div className="order-last min-w-0 flex-1 basis-full sm:order-none sm:basis-auto">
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
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted">
            <span>{formatTime(current)}</span>
            <span className="text-[10px] uppercase tracking-[0.12em]" aria-live="polite">
              {playing ? "Playing" : current > 0 ? "Paused" : "Ready"}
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
        <audio
          ref={audioRef}
          src={recording.audioUrl}
          preload="metadata"
          className="hidden"
          data-testid="audio-element"
        />
      )}
    </article>
  );
}
