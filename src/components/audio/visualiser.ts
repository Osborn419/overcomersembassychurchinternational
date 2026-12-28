/**
 * Frequency data for the public audio visualiser.
 *
 * This module deliberately has no React or browser-global dependency. The
 * analyser is read only while a player is playing; the component decides when
 * to schedule a frame. Keeping the conversion pure makes silent input, bin
 * grouping and the reduced-motion decision straightforward to test.
 */

export const VISUALISER_BAR_COUNT = 48;

export type FrequencyAnalyser = {
  frequencyBinCount: number;
  getByteFrequencyData(array: Uint8Array): void;
};

/** Create and connect the one Web Audio graph used by a player. */
export function createAnalyserGraph(
  context: AudioContext,
  audio: HTMLAudioElement,
): { source: MediaElementAudioSourceNode; analyser: AnalyserNode } {
  const source = context.createMediaElementSource(audio);
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.72;
  source.connect(analyser);
  analyser.connect(context.destination);
  return { source, analyser };
}

/** Convert FFT bytes into evenly spaced, normalised display bars. */
export function spectrumFromBytes(bytes: Uint8Array, count = VISUALISER_BAR_COUNT): number[] {
  if (!Number.isInteger(count) || count < 1) return [];
  if (bytes.length === 0) return Array.from({ length: count }, () => 0);

  /*
   * Music has very little useful energy in the highest FFT bins. Stop at 85%
   * of the available bins and average each band instead of displaying a row of
   * noisy, mostly empty high-frequency bars.
   */
  const usable = Math.max(1, Math.floor(bytes.length * 0.85));
  return Array.from({ length: count }, (_, index) => {
    const from = Math.min(usable - 1, Math.floor((index / count) * usable));
    const to = Math.max(from + 1, Math.min(usable, Math.floor(((index + 1) / count) * usable)));
    let total = 0;
    for (let bin = from; bin < to; bin += 1) total += Number(bytes[bin]) || 0;
    return Math.max(0, Math.min(1, total / ((to - from) * 255)));
  });
}

/** Read the current AnalyserNode without retaining a second, stale buffer. */
export function readSpectrum(
  analyser: FrequencyAnalyser,
  count = VISUALISER_BAR_COUNT,
): number[] {
  const bytes = new Uint8Array(Math.max(0, analyser.frequencyBinCount));
  analyser.getByteFrequencyData(bytes);
  return spectrumFromBytes(bytes, count);
}

/** Reduced motion means a static spectrum, not an infinite CSS/RAF loop. */
export function shouldAnimateVisualiser(playing: boolean, reducedMotion: boolean): boolean {
  return playing && !reducedMotion;
}
