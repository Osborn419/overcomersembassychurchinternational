import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import type { AudioRecording } from "@/lib/audio";
import { AudioPlayerCard, AudioPlayerForUrl } from "@/components/audio/audio-player";
import {
  createAnalyserGraph,
  readSpectrum,
  shouldAnimateVisualiser,
  spectrumFromBytes,
} from "@/components/audio/visualiser";

test("the visualiser reads the analyser's current frequency bins", () => {
  let calls = 0;
  const analyser = {
    frequencyBinCount: 4,
    getByteFrequencyData(array: Uint8Array) {
      calls += 1;
      array.set([0, 255, 128, 64]);
    },
  };
  const spectrum = readSpectrum(analyser, 2);
  assert.equal(calls, 1);
  assert.equal(spectrum.length, 2);
  assert.ok(spectrum.every((value) => value >= 0 && value <= 1));
  assert.notDeepEqual(spectrum, [0, 0]);
});

test("silent and malformed frequency data produce safe flat bars", () => {
  assert.deepEqual(spectrumFromBytes(new Uint8Array(0), 4), [0, 0, 0, 0]);
  assert.deepEqual(spectrumFromBytes(new Uint8Array([0, 0, 0, 0]), 4), [0, 0, 0, 0]);
  assert.deepEqual(spectrumFromBytes(new Uint8Array([255, 255]), 0), []);
  assert.ok(spectrumFromBytes(new Uint8Array([255, 255]), 4).every((value) => value === 1));
});

test("the player graph creates one analyser and connects source to destination", () => {
  const audio = {} as HTMLAudioElement;
  const destination = {} as AudioDestinationNode;
  const connections: unknown[] = [];
  const analyser = {
    fftSize: 0,
    smoothingTimeConstant: 0,
    connect(node: unknown) { connections.push(["analyser", node]); },
  } as unknown as AnalyserNode;
  const source = {
    connect(node: unknown) { connections.push(["source", node]); },
  } as unknown as MediaElementAudioSourceNode;
  const context = {
    destination,
    createMediaElementSource(element: HTMLAudioElement) {
      assert.equal(element, audio);
      return source;
    },
    createAnalyser() { return analyser; },
  } as unknown as AudioContext;

  const graph = createAnalyserGraph(context, audio);
  assert.equal(graph.source, source);
  assert.equal(graph.analyser, analyser);
  assert.equal(analyser.fftSize, 256);
  assert.equal(analyser.smoothingTimeConstant, 0.72);
  assert.deepEqual(connections, [["source", analyser], ["analyser", destination]]);
});

test("pause and reduced motion never schedule another animation frame", () => {
  assert.equal(shouldAnimateVisualiser(true, false), true);
  assert.equal(shouldAnimateVisualiser(false, false), false);
  assert.equal(shouldAnimateVisualiser(true, true), false);
  assert.equal(shouldAnimateVisualiser(false, true), false);
});

test("the shared player renders an analyser canvas rather than a decorative equalizer", () => {
  const recording: AudioRecording = {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "test-recording",
    title: "Test recording",
    description: null,
    speaker: null,
    recordedOn: null,
    category: "sermon",
    audioUrl: "/media/test/audio.mp3",
    audioAssetId: "22222222-2222-4222-8222-222222222222",
    coverUrl: null,
    coverAssetId: null,
    durationSeconds: 120,
    isPublished: true,
    sortOrder: 1,
    association: null,
  };
  const html = renderToStaticMarkup(createElement(AudioPlayerCard, { recording }));
  assert.match(html, /data-testid="audio-visualiser"/);
  assert.match(html, /<canvas/);
  assert.match(html, /data-testid="audio-element"/);
  assert.doesNotMatch(html, /oeci-eq|waveformHeights/);
});

test("URL-only legacy and admin previews use the same analyser player", () => {
  const html = renderToStaticMarkup(createElement(AudioPlayerForUrl, {
    audioUrl: "/media/test/legacy.wav",
    title: "Legacy recording",
  }));
  assert.match(html, /data-testid="audio-visualiser"/);
  assert.match(html, /data-testid="audio-element"/);
  assert.match(html, /src="\/media\/test\/legacy.wav"/);
});
