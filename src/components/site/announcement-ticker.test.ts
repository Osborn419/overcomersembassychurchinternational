/**
 * Render the real server component, rather than merely looking for CSS class
 * names. A long message and a long URL must both survive into the HTML.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { AnnouncementTicker } from "./announcement-ticker";
import type { AnnouncementRecord } from "@/lib/content";

const longTitle = "A complete announcement for the whole Embassy family";
const longBody = [
  "We welcome everyone to our fellowship gathering this Sunday at 7:20 in the morning.",
  "Please bring your Bible, a notebook and a willing heart as we worship together.",
  "Families with children should come to the children's ministry entrance on arrival.",
  "Guests can ask any member of the welcome team for directions and assistance.",
  "After the service we will share tea and refreshments in the church fellowship hall.",
  "Please review the full arrangements at https://overcomersembassy.org/announcements/fellowship-gathering-arrangements-for-families-children-guests-and-visitors",
  "Closing blessing: Grace and peace to you and your household. We look forward to worshipping with you.",
].join("\n");

const announcement: AnnouncementRecord = {
  id: "00000000-0000-4000-8000-000000000001",
  title: longTitle,
  body: longBody,
  importance: "high",
  category: "welcome",
  publishAt: "2026-12-28T08:00:00.000Z",
};

function html() {
  return renderToStaticMarkup(createElement(AnnouncementTicker, { announcements: [announcement] }));
}

test("the public announcement renders its entire long title and body", () => {
  const markup = html();
  assert.ok(markup.includes(longTitle), "full title must survive rendering");
  // JSX renders a newline between text segments as a React separator comment.
  // Remove only that serialization marker; all source line breaks remain.
  const renderedBody = markup.replace(/<!-- -->/g, "").replaceAll("&#x27;", "'");
  assert.ok(renderedBody.includes(longBody), `full body must survive rendering; got: ${renderedBody.slice(renderedBody.indexOf("data-announcement-body"))}`);
  assert.match(markup, /Important announcement/);
  assert.match(markup, /data-announcement-body/);
  assert.match(markup, /class="[^"]*whitespace-pre-wrap[^"]*break-words[^"]*" data-announcement-title/);
  assert.match(markup, /class="[^"]*whitespace-pre-wrap[^"]*break-words[^"]*" data-announcement-body/);
  assert.match(markup, /break-words/);
  assert.match(markup, /leading-relaxed/);
  assert.doesNotMatch(markup, /class="[^"]*(?:truncate|line-clamp|overflow-hidden|whitespace-nowrap|hidden)[^"]*"/);
});

test("the publication date remains attached to the complete message", () => {
  const markup = html();
  assert.match(markup, /<time dateTime="2026-12-28T08:00:00.000Z"/);
  assert.match(markup, /28 Dec 2026/);
  assert.ok(markup.includes("Closing blessing: Grace and peace"));
});

test("empty announcement lists render nothing", () => {
  assert.equal(renderToStaticMarkup(createElement(AnnouncementTicker, { announcements: [] })), "");
});
