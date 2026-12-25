/**
 * The recorded site tour, checked against the bytes on disk.
 *
 * A player that promises a video and finds nothing is worse than no player: the
 * visitor sees a black rectangle and assumes the site is broken. These tests tie
 * the description in `help.ts` to the actual files in `public/media`, so a
 * missing or truncated upload fails the build instead of reaching a phone.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { SITE_TOUR_VIDEO, formatVideoDuration } from "./help";

const PUBLIC = join(process.cwd(), "public");

function sizeOf(urlPath: string): number {
  return statSync(join(PUBLIC, urlPath.replace(/^\//, ""))).size;
}

test("the video, poster and captions are real files in public/", () => {
  assert.ok(sizeOf(SITE_TOUR_VIDEO.src) > 5 * 1024 * 1024, "the MP4 is missing or truncated");
  assert.ok(sizeOf(SITE_TOUR_VIDEO.poster) > 20 * 1024, "the poster is missing");
  assert.ok(sizeOf(SITE_TOUR_VIDEO.captions) > 500, "the WebVTT captions are missing");
  assert.ok(sizeOf(SITE_TOUR_VIDEO.captionsSrt) > 500, "the SRT captions are missing");
});

test("the video is landscape 16:9 and states a plausible length", () => {
  assert.equal(SITE_TOUR_VIDEO.width / SITE_TOUR_VIDEO.height, 16 / 9);
  assert.ok(SITE_TOUR_VIDEO.durationSeconds > 120, "a tutorial this short is not a tour");
  assert.ok(SITE_TOUR_VIDEO.durationSeconds < 900, "unexpectedly long for one file");
  assert.equal(formatVideoDuration(318), "5 min 18 s");
  assert.equal(formatVideoDuration(60), "1 min 00 s");
});

test("every chapter starts inside the video and in order", () => {
  const chapters = SITE_TOUR_VIDEO.chapters;
  assert.equal(chapters.length, 12);
  assert.equal(chapters[0]!.n, 1);
  let previous = -1;
  for (const [index, chapter] of chapters.entries()) {
    assert.equal(chapter.n, index + 1);
    assert.ok(chapter.start > previous, `${chapter.title} is out of order`);
    assert.ok(chapter.start < SITE_TOUR_VIDEO.durationSeconds, `${chapter.title} starts after the end`);
    assert.ok(chapter.title.length > 3);
    previous = chapter.start;
  }
});

test("the captions file is WebVTT and the SRT is SRT", () => {
  const vtt = readFileSync(join(PUBLIC, "media/ocei-website-tutorial.vtt"), "utf8");
  const srt = readFileSync(join(PUBLIC, "media/ocei-website-tutorial.srt"), "utf8");
  // WebVTT requires a line ending after the header. `\r?` because a Windows checkout
  // may have converted the file to CRLF, where `^WEBVTT\n` never matches — a false
  // failure about a caption file that is perfectly valid.
  assert.match(vtt, /^WEBVTT\r?\n/);
  assert.match(vtt, /00:\d{2}:\d{2}\.\d{3} --> /);
  assert.match(srt, /00:\d{2}:\d{2},\d{3} --> /);
  // The captions must cover the tour, not a fragment of it.
  assert.ok(vtt.split("-->").length > 20, "too few caption cues");
});

test("the video never links to a third-party host", () => {
  const base = new URL(SITE_TOUR_VIDEO.src, "https://example.org");
  assert.equal(base.origin, "https://example.org");
  assert.equal(SITE_TOUR_VIDEO.src.startsWith("/media/"), true);
});
