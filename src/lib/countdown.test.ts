/**
 * Countdown arithmetic and programme promotion selection.
 *
 * The countdown must be exact in Africa/Accra for every viewer: programme
 * times are absolute instants, so 19:20 on 31 December 2026 in Accra is the
 * same instant everywhere. These tests pin the upcoming → live → completed
 * transitions, the "no valid start, no countdown" honesty rule, and the
 * administrator promotion window that decides homepage featuring.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeCountdown,
  countdownLabel,
  hasValidStart,
} from "./countdown";
import {
  featuredProgramme,
  mergeProgrammes,
  promotionActive,
  type Programme,
} from "./programmes";

// 31st Night Service: 31 Dec 2026, 19:20 Africa/Accra (= 19:20Z) to midnight.
const START = "2026-12-31T19:20:00.000Z";
const END = "2027-01-01T00:00:00.000Z";

test("a programme days away counts down days, hours, minutes and seconds", () => {
  const now = Date.parse("2026-12-29T17:18:37.000Z");
  const parts = computeCountdown({ startsAt: START, endsAt: END, now });
  assert.equal(parts.state, "upcoming");
  assert.deepEqual(
    { d: parts.days, h: parts.hours, m: parts.minutes, s: parts.seconds },
    { d: 2, h: 2, m: 1, s: 23 },
  );
});

test("the countdown is exact at the start instant and live during the programme", () => {
  const atStart = computeCountdown({ startsAt: START, endsAt: END, now: Date.parse(START) });
  assert.equal(atStart.state, "live");
  const during = computeCountdown({
    startsAt: START, endsAt: END, now: Date.parse("2026-12-31T23:00:00.000Z"),
  });
  assert.equal(during.state, "live");
  assert.equal(during.msUntilEnd, 3_600_000);
});

test("after the end instant the programme is completed, with zeroes", () => {
  const parts = computeCountdown({ startsAt: START, endsAt: END, now: Date.parse(END) });
  assert.equal(parts.state, "completed");
  assert.equal(parts.days + parts.hours + parts.minutes + parts.seconds, 0);
});

test("no valid start means no countdown — never a fabricated midnight", () => {
  assert.equal(computeCountdown({ startsAt: null }).state, "unscheduled");
  assert.equal(computeCountdown({ startsAt: "not-a-date" }).state, "unscheduled");
  assert.equal(hasValidStart(null), false);
  assert.equal(hasValidStart(START), true);
});

test("a live programme with no end supplied stays live, without inventing one", () => {
  const parts = computeCountdown({ startsAt: START, endsAt: null, now: Date.parse("2027-06-01T00:00:00Z") });
  assert.equal(parts.state, "live");
  assert.equal(parts.msUntilEnd, 0);
});

test("an end before the start is unscheduled data, not a countdown", () => {
  const parts = computeCountdown({
    startsAt: END, endsAt: START, now: Date.parse(START),
  });
  assert.equal(parts.state, "unscheduled");
});

test("labels describe each state in words", () => {
  assert.match(
    countdownLabel({ title: "31st Night Service", startsAt: START, now: Date.parse("2026-12-31T18:20:00Z") }),
    /begins in 0 days, 1 hour, 0 minutes and 0 seconds/,
  );
  assert.match(
    countdownLabel({ title: "31st Night Service", startsAt: START, endsAt: END, now: Date.parse("2026-12-31T20:00:00Z") }),
    /is happening now/,
  );
  assert.match(
    countdownLabel({ title: "31st Night Service", startsAt: START, endsAt: END, now: Date.parse(END) }),
    /has ended/,
  );
});

/* ------------------------------------------------------- promotion window */

function programme(overrides: Partial<Programme> = {}): Programme {
  return {
    slug: "p",
    title: "Programme",
    date: "2026-12-31",
    startsAt: START,
    endsAt: END,
    timeNote: "19:20, Ghana time.",
    venue: null,
    note: "note",
    source: "published",
    href: "/events/p",
    isFeatured: false,
    promotionStartsAt: null,
    promotionEndsAt: null,
    promotionHeadline: null,
    ...overrides,
  };
}

test("promotion is active with no window, and respects both bounds", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  assert.equal(promotionActive(programme(), now), true);
  assert.equal(
    promotionActive(programme({ promotionStartsAt: "2026-12-20T00:00:00Z" }), now),
    false,
  );
  assert.equal(
    promotionActive(programme({ promotionEndsAt: "2026-12-10T00:00:00Z" }), now),
    false,
  );
  assert.equal(
    promotionActive(
      programme({
        promotionStartsAt: "2026-12-01T00:00:00Z",
        promotionEndsAt: "2026-12-31T00:00:00Z",
      }),
      now,
    ),
    true,
  );
});

test("the featured programme leads, but an expired promotion falls back to next", () => {
  const list = [
    programme({ slug: "soon", date: "2026-12-13" }),
    programme({
      slug: "featured",
      date: "2026-12-31",
      isFeatured: true,
      promotionEndsAt: "2026-12-01T00:00:00Z",
    }),
  ];
  const now = new Date("2026-12-15T12:00:00Z");
  assert.equal(featuredProgramme(list, now)?.slug, "soon");

  const active = [
    list[0],
    programme({ slug: "featured", date: "2026-12-31", isFeatured: true }),
  ];
  assert.equal(featuredProgramme(active, now)?.slug, "featured");
});

test("a published 31st Night record wins over the confirmed overlay", () => {
  const list = mergeProgrammes({
    events: [{
      id: "11111111-1111-4111-8111-111111111111",
      slug: "31st-night-service-2026-12-31",
      title: "31st Night Service — edited in admin",
      summary: "Edited summary.",
      description: null,
      category: "service",
      startsAt: START,
      endsAt: END,
      timezone: "Africa/Accra",
      venue: "Edited venue",
      requiresRegistration: false,
      capacity: null,
      contentStatus: "verified",
      registeredCount: 0,
      isPublished: true,
      approvalStatus: "approved",
      isFeatured: true,
      promotionHeadline: "Close the year with us.",
    }],
    from: "2026-12-01",
  });
  // Default overlay also contains the 31st entry (same slug and date+title key
  // differs by title suffix, but the slug match must deduplicate).
  const matches = list.filter((p) => p.slug === "31st-night-service-2026-12-31");
  assert.equal(matches.length, 1);
  assert.equal(matches[0].source, "published");
  assert.equal(matches[0].title, "31st Night Service — edited in admin");
  assert.equal(matches[0].startsAt, START);
  assert.equal(matches[0].endsAt, END);
  assert.equal(matches[0].isFeatured, true);
});
