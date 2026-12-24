/**
 * Programme read-model tests.
 *
 * The church publishes programmes through /admin/events. These tests pin the
 * rule that the public pages and the AI assistant read that same published
 * record set, that an unpublished or draft record never becomes visible, and
 * that a programme the church confirmed earlier is not listed twice alongside
 * its published twin.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import type { EventRecord } from "./content";
import type { ConfirmedProgramme } from "./confirmed-programmes";
import {
  assistantProgrammeLines,
  churchDate,
  daysUntil,
  eventTimeNote,
  groupProgrammesByDate,
  mergeProgrammes,
  nextProgramme,
  programmeFromEvent,
} from "./programmes";

function event(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "watchnight-service",
    title: "Watchnight Service",
    summary: "A night of prayer and thanksgiving to close the year.",
    description: null,
    category: "service",
    startsAt: "2026-12-31T21:00:00.000Z",
    endsAt: null,
    timezone: "Africa/Accra",
    venue: "JWPW+398, Sakumono",
    requiresRegistration: false,
    capacity: null,
    contentStatus: "verified",
    registeredCount: 0,
    ...overrides,
  };
}

const overlay: ConfirmedProgramme[] = [
  {
    slug: "pastor-appreciation-sunday",
    title: "Pastor Appreciation Sunday",
    date: "2026-12-13",
    note: "A Sunday set aside to honour the Head Pastor.",
    timeNote: "Service time not yet supplied.",
  },
];

test("a published, verified event is visible to every surface", () => {
  const list = mergeProgrammes({ events: [event()], confirmed: [], from: "2026-12-01" });
  assert.equal(list.length, 1);
  const [programme] = list;
  assert.equal(programme.title, "Watchnight Service");
  assert.equal(programme.date, "2026-12-31");
  assert.equal(programme.source, "published");
  assert.equal(programme.venue, "JWPW+398, Sakumono");
  assert.equal(programme.href, "/events/watchnight-service");
});

test("unpublished, draft and dateless events never appear", () => {
  const draft = event({ slug: "draft", contentStatus: "placeholder" });
  const unverified = event({ slug: "unverified", contentStatus: "pending" });
  const dateless = event({ slug: "dateless", startsAt: null });
  const list = mergeProgrammes({
    events: [draft, unverified, dateless],
    confirmed: [],
    from: "2026-12-01",
  });
  assert.deepEqual(list, []);
});

test("a programme the church confirmed is not listed twice once published", () => {
  const publishedTwin = event({
    slug: "pastor-appreciation-sunday",
    title: "Pastor Appreciation Sunday",
    summary: null,
    startsAt: "2026-12-13T09:00:00.000Z",
    venue: null,
  });
  const list = mergeProgrammes({
    events: [publishedTwin],
    confirmed: overlay,
    from: "2026-12-01",
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].source, "published", "the editable admin row replaces the static copy");
  assert.equal(list[0].date, "2026-12-13");
});

test("editing Christmas replaces only 25 December and keeps 31st Night separate", () => {
  const christmas = event({
    slug: "christmas-day-programme-2026-12-25",
    title: "Special Christmas Service",
    startsAt: "2026-12-25T08:20:00.000Z",
    endsAt: "2026-12-25T10:30:00.000Z",
  });
  const christmasOverlay: ConfirmedProgramme = {
    slug: "christmas-day-programme-2026-12-25",
    title: "Christmas Day Programme",
    date: "2026-12-25",
    note: "Original confirmed wording.",
    timeNote: "8:20 AM – 10:30 AM.",
  };
  const watchnight: ConfirmedProgramme = {
    slug: "31st-night-service-2026-12-31",
    title: "31st Night Service",
    date: "2026-12-31",
    note: "The watch-night service.",
    timeNote: "7:20 PM – midnight.",
  };
  const list = mergeProgrammes({ events: [christmas], confirmed: [christmasOverlay, watchnight], from: "2026-12-01" });
  assert.deepEqual(list.map((programme) => [programme.title, programme.date]), [
    ["Special Christmas Service", "2026-12-25"],
    ["31st Night Service", "2026-12-31"],
  ]);
});

test("the same programme published under two slugs is shown once", () => {
  const first = event({ slug: "christmas-day", title: "Christmas Day Programme", startsAt: "2026-12-25T09:00:00.000Z" });
  const second = event({ id: "x", slug: "christmas-day-2", title: "Christmas  Day Programme", startsAt: "2026-12-25T10:00:00.000Z" });
  const list = mergeProgrammes({ events: [first, second], confirmed: [], from: "2026-12-01" });
  assert.equal(list.length, 1);
});

test("past programmes drop out instead of ageing in place", () => {
  const list = mergeProgrammes({
    events: [event({ startsAt: "2026-11-30T09:00:00.000Z" }), event({ slug: "later", startsAt: "2026-12-24T09:00:00.000Z" })],
    confirmed: [],
    from: "2026-12-01",
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].slug, "later");
});

test("the list is ordered by date, then by title", () => {
  const list = mergeProgrammes({
    events: [
      event({ slug: "c", title: "C Programme", startsAt: "2026-12-31T09:00:00.000Z" }),
      event({ slug: "b", title: "B Programme", startsAt: "2026-12-13T09:00:00.000Z" }),
      event({ slug: "a", title: "A Programme", startsAt: "2026-12-13T14:00:00.000Z" }),
    ],
    confirmed: [],
    from: "2026-12-01",
  });
  assert.deepEqual(list.map((p) => p.title), ["A Programme", "B Programme", "C Programme"]);
  assert.equal(nextProgramme(list)?.title, "A Programme");
});

test("a date-only programme states that no time was supplied", () => {
  const programme = programmeFromEvent(event({ startsAt: null }));
  assert.equal(programme, null);
  assert.equal(eventTimeNote({ startsAt: null, endsAt: null, timezone: "Africa/Accra" }), "Time to be confirmed.");
});

test("a published time is reported as given, and never padded with a guess", () => {
  assert.equal(
    eventTimeNote({ startsAt: "2026-12-31T21:00:00.000Z", endsAt: null, timezone: "Africa/Accra" }),
    "21:00, Ghana time.",
  );
  assert.equal(
    eventTimeNote({ startsAt: "2026-12-31T21:00:00.000Z", endsAt: "2026-12-31T23:30:00.000Z", timezone: "Africa/Accra" }),
    "21:00–23:30, Ghana time.",
  );
  assert.equal(
    eventTimeNote({ startsAt: "2026-12-31T21:00:00.000Z", endsAt: "2027-01-01T01:00:00.000Z", timezone: "Africa/Accra" }),
    "21:00 to 1 Jan 2027, Ghana time.",
  );
});

test("a programme without a summary or a venue says so instead of inventing them", () => {
  const list = mergeProgrammes({
    events: [event({ summary: null, venue: null })],
    confirmed: [],
    from: "2026-12-01",
  });
  assert.equal(list[0].venue, null);
  assert.match(list[0].note, /has published the date/i);
});

test("the civil date is the church's date, not the server's", () => {
  // 00:30 on 1 January in a +01:00 zone is still 31 December in Accra.
  assert.equal(churchDate("2027-01-01T00:30:00+01:00"), "2026-12-31");
  assert.equal(churchDate("2026-12-31T23:30:00.000Z"), "2026-12-31");
});

test("daysUntil counts whole days in the church's timezone", () => {
  const [programme] = mergeProgrammes({ events: [event()], confirmed: [], from: "2026-12-01" });
  assert.equal(daysUntil(programme, "2026-12-31"), 0);
  assert.equal(daysUntil(programme, "2026-12-01"), 30);
  assert.equal(daysUntil(programme, "2027-01-01"), -1);
});

test("the assistant is told exactly what the pages show", () => {
  const list = mergeProgrammes({
    events: [
      event(),
      event({ slug: "hidden", title: "Hidden Draft", contentStatus: "placeholder" }),
    ],
    confirmed: overlay,
    from: "2026-12-01",
  });
  const lines = assistantProgrammeLines(list).join("\n");
  assert.match(lines, /Watchnight Service — Thursday,? 31 December 2026/);
  assert.match(lines, /Pastor Appreciation Sunday — Sunday,? 13 December 2026/);
  assert.equal(lines.includes("Hidden Draft"), false, "a draft must never reach the assistant");
  assert.match(lines, /Do not invent programmes/);
});

test("with nothing published the assistant is told to admit it", () => {
  const lines = assistantProgrammeLines([]).join("\n");
  assert.match(lines, /No programme dates are currently published or confirmed/);
  assert.match(lines, /Do not invent/);
});
test("activities on the same date are arranged inside one date group", () => {
  const list = mergeProgrammes({
    events: [
      event({ slug: "christmas-programme", title: "Christmas Day Programme", startsAt: "2026-12-25T08:20:00.000Z" }),
      event({ slug: "special-christmas-service", title: "Special Christmas Service", startsAt: "2026-12-25T10:30:00.000Z" }),
      event({ slug: "watchnight", title: "31st Night Service", startsAt: "2026-12-31T19:20:00.000Z" }),
    ],
    confirmed: [],
    from: "2026-12-01",
  });
  const groups = groupProgrammesByDate(list);
  assert.deepEqual(groups.map((group) => group.date), ["2026-12-25", "2026-12-31"]);
  assert.equal(groups[0].programmes.length, 2);
  assert.equal(groups[1].programmes.length, 1);
});
