/**
 * Video-link tests.
 *
 * The sermon and tutorial renderers put administrator-supplied URLs into an
 * `<iframe>`. These tests pin the allow-list that makes that safe: only https,
 * only YouTube and Vimeo, only a bare video id, and the embed URL is always
 * rebuilt from the validated id rather than passed through.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { isEmbeddableVideo, resolveVideoEmbed, safeExternalUrl } from "./video";

test("a YouTube watch URL becomes a privacy-preserving embed", () => {
  const embed = resolveVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.ok(embed);
  assert.equal(embed.provider, "youtube");
  assert.equal(embed.embedUrl, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(embed.watchUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
});

test("share, shorts, live and embed YouTube shapes all resolve to the same id", () => {
  const shapes = [
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  ];

  for (const url of shapes) {
    const embed = resolveVideoEmbed(url);
    assert.ok(embed, `${url} should resolve`);
    assert.equal(embed.embedUrl, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", url);
  }
});

test("Vimeo links resolve to the player with the numeric id", () => {
  for (const url of [
    "https://vimeo.com/76979871",
    "https://player.vimeo.com/video/76979871",
  ]) {
    const embed = resolveVideoEmbed(url);
    assert.ok(embed, url);
    assert.equal(embed.provider, "vimeo");
    assert.equal(embed.embedUrl, "https://player.vimeo.com/video/76979871");
    assert.equal(embed.watchUrl, "https://vimeo.com/76979871");
  }
});

test("the embed URL never contains anything but the video id", () => {
  const embed = resolveVideoEmbed(
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&index=4&autoplay=1",
  );
  assert.ok(embed);
  assert.equal(embed.embedUrl, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(embed.embedUrl.includes("list"), false);
  assert.equal(embed.embedUrl.includes("autoplay"), false);
});

test("non-https schemes are refused", () => {
  for (const url of [
    "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
  ]) {
    assert.equal(resolveVideoEmbed(url), null, url);
    assert.equal(safeExternalUrl(url), null, url);
  }
});

test("credentials embedded in the URL are refused", () => {
  const url = "https://user:secret@www.youtube.com/watch?v=dQw4w9WgXcQ";
  assert.equal(safeExternalUrl(url), null);
  assert.equal(resolveVideoEmbed(url), null);
});

test("hosts that are not on the allow-list are never framed", () => {
  for (const url of [
    "https://evil.example.com/embed/dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://vimeo.co/76979871",
  ]) {
    assert.equal(resolveVideoEmbed(url), null, url);
  }
});

test("malformed or missing ids are refused", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/watch",
    "https://youtu.be/",
    "https://vimeo.com/notanid",
    "https://vimeo.com/12",
    "https://www.youtube.com/channel/UC1234567890",
  ]) {
    assert.equal(resolveVideoEmbed(url), null, url);
  }
});

test("empty and whitespace-only input resolve to nothing", () => {
  for (const value of [null, undefined, "", "   "]) {
    assert.equal(resolveVideoEmbed(value), null);
    assert.equal(safeExternalUrl(value), null);
    assert.equal(isEmbeddableVideo(value), false);
  }
});

test("an outbound-only link still has to be a clean https URL", () => {
  assert.equal(safeExternalUrl("https://example.com/teaching"), "https://example.com/teaching");
  assert.equal(safeExternalUrl("https://localhost:3000"), null);
  assert.equal(safeExternalUrl("mailto:office@example.com"), null);
  assert.equal(safeExternalUrl("//example.com/x"), null);
});
