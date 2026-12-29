/**
 * Structured-data tests.
 *
 * These pin the integrity rule the JSON-LD was written under: every node is
 * built from values the church has actually supplied (`CHURCH`,
 * `WEEKLY_SERVICES`, `SUNDAY_VENUE`, the programme read model) and nothing is
 * invented. Concretely: no street address, no social links, no opening hour
 * beyond the two confirmed weekly services, and no `Event` for a programme the
 * church gave a date for but not a time.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { CHURCH, WEEKLY_SERVICES, dayName } from "./church";
import { MAPS_PLACE_URL, SUNDAY_VENUE, SUNDAY_VENUE_FULL } from "./confirmed-programmes";
import {
  breadcrumbJsonLd,
  CHURCH_ADDRESS,
  churchJsonLd,
  programmeEventJsonLd,
  programmeEventJsonLdList,
  websiteJsonLd,
} from "./structured-data";
import type { Programme } from "./programmes";

function programme(overrides: Partial<Programme> = {}): Programme {
  return {
    slug: "watchnight-service",
    title: "31st Night Service",
    date: "2026-12-31",
    startsAt: "2026-12-31T19:20:00.000Z",
    endsAt: "2027-01-01T00:00:00.000Z",
    timeNote: "7:20 PM – 12:00 midnight",
    venue: SUNDAY_VENUE_FULL,
    note: "A night of prayer and thanksgiving to close the year.",
    source: "confirmed",
    href: "/events/watchnight-service",
    /* PR #30's promotion fields: present on every real programme, so the
       fixture carries them too rather than the type bending to the test. */
    isFeatured: false,
    promotionStartsAt: null,
    promotionEndsAt: null,
    promotionHeadline: null,
    ...overrides,
  };
}

test("the WebSite node is identified, named and linked to the church", () => {
  const node = websiteJsonLd();
  assert.equal(node["@type"], "WebSite");
  assert.ok(String(node["@id"]).endsWith("/#website"));
  assert.equal(node.name, CHURCH.name);
  assert.deepEqual(node.alternateName, [CHURCH.shortName, CHURCH.acronym]);
  assert.equal(node.inLanguage, CHURCH.defaultLocale);
  const publisher = node.publisher as Record<string, unknown>;
  assert.equal(publisher["@type"], "Church");
});

test("the Church node carries only verified identity and contact facts", () => {
  const node = churchJsonLd();
  assert.equal(node["@type"], "Church");
  assert.equal(node.name, CHURCH.name);
  assert.equal(node.slogan, CHURCH.motto);
  assert.equal(node.telephone, CHURCH.contact.phoneDial);
  assert.equal(node.email, CHURCH.contact.email);
  assert.equal(node.hasMap, MAPS_PLACE_URL);

  const founder = node.founder as Record<string, unknown>;
  assert.equal(founder.name, CHURCH.headPastor.name);
  assert.equal(founder.jobTitle, CHURCH.headPastor.title);
});

test("the Church node publishes exactly the two confirmed weekly services", () => {
  const node = churchJsonLd();
  const hours = node.openingHoursSpecification as Record<string, unknown>[];
  assert.equal(hours.length, WEEKLY_SERVICES.length);
  WEEKLY_SERVICES.forEach((service, index) => {
    assert.equal(hours[index]["@type"], "OpeningHoursSpecification");
    assert.equal(hours[index].dayOfWeek, `https://schema.org/${dayName(service.dayOfWeek)}`);
    assert.equal(hours[index].opens, service.start);
    assert.equal(hours[index].closes, service.end);
  });
});

test("the Church location is the supplied Plus Code, its recovered coordinates and the maps link", () => {
  const node = churchJsonLd();
  const location = node.location as Record<string, unknown>;
  assert.equal(location.name, SUNDAY_VENUE_FULL);
  const geo = location.geo as Record<string, unknown>;
  assert.equal(geo.latitude, SUNDAY_VENUE.latitude);
  assert.equal(geo.longitude, SUNDAY_VENUE.longitude);
  assert.ok(String(location.description).includes(SUNDAY_VENUE.fullPlusCode));
});

test("no invented facts: no street address and no social accounts", () => {
  const node = churchJsonLd();
  const address = node.address as Record<string, unknown>;
  // The church has supplied locality, region and country — never a street.
  assert.equal(address.streetAddress, undefined);
  assert.equal(address.addressLocality, CHURCH_ADDRESS.addressLocality);
  assert.equal(address.addressCountry, "GH");
  // No social profile may be claimed on the church's behalf.
  assert.equal(node.sameAs, undefined);
  assert.ok(!JSON.stringify(node).match(/facebook|instagram|tiktok|x\.com/));
});

test("breadcrumbs are numbered from one and end at the page itself", () => {
  // The visible trail the Breadcrumbs component renders, Home first.
  const trail = [
    { name: "Home", path: "/" },
    { name: "About", path: "/about" },
    { name: CHURCH.headPastor.name, path: "/about/pastor" },
  ];
  const node = breadcrumbJsonLd(trail);
  assert.equal(node["@type"], "BreadcrumbList");
  const items = node.itemListElement as Record<string, unknown>[];
  assert.equal(items.length, 3);
  items.forEach((item, index) => {
    assert.equal(item.position, index + 1);
    const target = item.item as string;
    assert.ok(target.startsWith("http"), `item ${index} must be absolute: ${target}`);
  });
  assert.equal((items.at(-1)!.item as string).endsWith("/about/pastor"), true);
  assert.equal((items[0].item as string).endsWith("/"), true);
});

test("a programme with a confirmed time becomes a schema.org Event", () => {
  const node = programmeEventJsonLd(programme())!;
  assert.ok(node, "a timed programme must produce an event");
  assert.equal(node["@type"], "Event");
  assert.equal(node.startDate, "2026-12-31T19:20:00.000Z");
  assert.equal(node.endDate, "2027-01-01T00:00:00.000Z");
  assert.equal(node.eventStatus, "https://schema.org/EventScheduled");
  assert.equal(node.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
  const location = node.location as Record<string, unknown>;
  assert.equal(location.name, SUNDAY_VENUE_FULL);
  const organizer = node.organizer as Record<string, unknown>;
  assert.equal(organizer["@type"], "Church");
  assert.equal(organizer.name, CHURCH.name);
});

test("the event URL points at the programme's own page", () => {
  const node = programmeEventJsonLd(programme())!;
  assert.ok(String(node.url).endsWith("/events/watchnight-service"));
});

test("a date-only programme produces no Event — a time is never invented", () => {
  const dateOnly = programme({ startsAt: null, endsAt: null });
  assert.equal(
    programmeEventJsonLd(dateOnly),
    null,
    "an Event without a startDate would publish a guess",
  );
});

test("a programme without its own venue falls back to the confirmed Sunday venue", () => {
  const node = programmeEventJsonLd(programme({ venue: null }))!;
  const location = node.location as Record<string, unknown>;
  assert.equal(location.name, SUNDAY_VENUE_FULL);
});

test("a published programme with no venue and no confirmed-time fallback has no location invented", () => {
  const node = programmeEventJsonLd(
    programme({ venue: null, source: "published" }),
  )!;
  assert.equal(node.location, undefined);
});

test("an event without an end keeps its start as the endDate", () => {
  const node = programmeEventJsonLd(programme({ endsAt: null }))!;
  assert.equal(node.endDate, node.startDate);
});

test("the list form filters date-only programmes out", () => {
  const list = programmeEventJsonLdList([
    programme(),
    programme({ slug: "pastor-appreciation-sunday", title: "Pastor Appreciation Sunday", startsAt: null, endsAt: null }),
  ]);
  assert.equal(list.length, 1);
});
