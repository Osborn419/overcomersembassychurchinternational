/**
 * Tests for the church-operations workstreams.
 *
 * Everything asserted here is pure: no database, no network. The rules that matter
 * most are the ones a busy administrator could get wrong by accident — publishing
 * a testimony without consent, leaving "LIVE NOW" on screen after a service, or a
 * hand-typed Mobile Money line reading as verified money.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import {
  ATTENDANCE_KINDS,
  sessionSummary,
  summarise,
  validateSessionInput,
} from "./attendance";
import { canContact, validateVisitorInput, visitorStats } from "./visitors";
import {
  bannerFor,
  isAllowedVideoUrl,
  resolveState,
  validateStreamInput,
  youtubeId,
  type Stream,
} from "./live";
import { groupByCategory, validateFaqInput, type Faq } from "./faq";
import { canPublish, publicOnly, validateSubmission } from "./testimonies";
import {
  formatGhs,
  givingCsv,
  parseAmountToPesewas,
  providerStatus,
  receiptNumber,
  summariseGiving,
  verifyWebhookSignature,
  type GivingRecord,
} from "./finance";
import { WEEKLY_SERVICES, dayName } from "../church";

/* ------------------------------------------------------------- attendance */

test("attendance summary counts present, late, absent and guests", () => {
  const stats = summarise([
    { status: "present", isGuest: false },
    { status: "present", isGuest: true },
    { status: "late", isGuest: false },
    { status: "absent", isGuest: false },
  ]);
  assert.equal(stats.present, 2);
  assert.equal(stats.late, 1);
  assert.equal(stats.absent, 1);
  assert.equal(stats.guests, 1);
  assert.equal(stats.attendanceRate, 75);
});

test("an empty register is not described as everybody absent", () => {
  assert.equal(sessionSummary({ present: 0, late: 0, absent: 0, guests: 0 }), "No one recorded yet");
  assert.equal(sessionSummary({ present: 40, late: 2, absent: 0, guests: 3 }), "40 present, 2 late, 3 guests");
});

test("a register needs a name, a known kind and an ISO date", () => {
  assert.deepEqual(validateSessionInput({ kind: "service", title: "Sunday Morning Service", occursOn: "2026-12-06" }), {});
  const errors = validateSessionInput({ kind: "party", title: " ", occursOn: "06/12/2026" });
  assert.ok(errors.title);
  assert.ok(errors.kind);
  assert.ok(errors.occursOn);
});

test("only the three known gathering kinds are offered", () => {
  assert.deepEqual(
    ATTENDANCE_KINDS.map((entry) => entry.value),
    ["service", "programme", "other"],
  );
});

/* --------------------------------------------------------------- visitors */

test("a visitor may be recorded with only a name and a date", () => {
  assert.deepEqual(
    validateVisitorInput({ fullName: "Ama Mensah", firstVisitOn: "2026-12-06", consentFollowUp: false }),
    {},
  );
});

test("follow-up consent without contact details is rejected", () => {
  const errors = validateVisitorInput({ fullName: "Ama Mensah", firstVisitOn: "2026-12-06", consentFollowUp: true });
  assert.ok(errors.consentFollowUp);
});

test("a visitor who did not consent cannot be marked for contact", () => {
  assert.equal(canContact({ consentFollowUp: false }), false);
  assert.equal(canContact({ consentFollowUp: true }), true);
});

test("visitor statistics count outcomes, not guesses", () => {
  const stats = visitorStats([
    { followUpStatus: "new", firstVisitOn: "2026-12-06" },
    { followUpStatus: "converted", firstVisitOn: "2026-12-06" },
    { followUpStatus: "converted", firstVisitOn: "2026-11-01" },
  ]);
  assert.equal(stats.total, 3);
  assert.equal(stats.awaitingContact, 1);
  assert.equal(stats.converted, 2);
});

/* -------------------------------------------------------------------- live */

const at = (iso: string) => new Date(iso);

function stream(overrides: Partial<Stream> = {}): Stream {
  return {
    id: "s1",
    title: "Sunday Morning Service",
    provider: "youtube",
    embedUrl: "https://www.youtube.com/watch?v=abcdefghijk",
    watchUrl: "https://www.youtube.com/watch?v=abcdefghijk",
    posterUrl: null,
    recordingUrl: null,
    scheduledStart: "2026-12-06T08:20:00.000Z",
    scheduledEnd: "2026-12-06T10:30:00.000Z",
    state: "live",
    isPublished: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

test("a stream is live only inside its published window", () => {
  assert.equal(resolveState(stream(), at("2026-12-06T09:00:00Z")), "live");
  // After the end time it is off air even though the record still says live.
  assert.equal(resolveState(stream(), at("2026-12-06T11:00:00Z")), "off_air");
  // Before the start it is upcoming.
  assert.equal(resolveState(stream(), at("2026-12-06T07:00:00Z")), "upcoming");
});

test("an unpublished stream is never live", () => {
  assert.equal(resolveState(stream({ isPublished: false }), at("2026-12-06T09:00:00Z")), "off_air");
});

test("the banner never claims a live stream when there is none", () => {
  const banner = bannerFor(null);
  assert.equal(banner.state, "off_air");
  assert.match(banner.heading, /No live stream/i);
  assert.equal(banner.cta, null);
});

test("an expired stream with a recording offers the recording", () => {
  const banner = bannerFor(
    stream({ state: "recorded", recordingUrl: "https://www.youtube.com/watch?v=abcdefghijk" }),
    at("2026-12-07T09:00:00Z"),
  );
  assert.equal(banner.state, "recorded");
  assert.equal(banner.cta?.label, "Watch the recording");
});

test("only https links on known video hosts are accepted", () => {
  assert.equal(isAllowedVideoUrl("https://www.youtube.com/watch?v=abcdefghijk"), true);
  assert.equal(isAllowedVideoUrl("https://youtu.be/abcdefghijk"), true);
  assert.equal(isAllowedVideoUrl("http://www.youtube.com/watch?v=abcdefghijk"), false);
  assert.equal(isAllowedVideoUrl("javascript:alert(1)"), false);
  assert.equal(isAllowedVideoUrl("https://example.com/embed/1"), false);
});

test("YouTube ids are read from both URL shapes", () => {
  assert.equal(youtubeId("https://www.youtube.com/watch?v=abcdefghijk"), "abcdefghijk");
  assert.equal(youtubeId("https://youtu.be/abcdefghijk"), "abcdefghijk");
  assert.equal(youtubeId("https://example.com/x"), null);
});

test("a stream needs a title, an approved link and an end after its start", () => {
  const errors = validateStreamInput({
    title: "Hi",
    embedUrl: "http://insecure.example",
    scheduledStart: "2026-12-06T10:00",
    scheduledEnd: "2026-12-06T09:00",
  });
  assert.ok(errors.title);
  assert.ok(errors.embedUrl);
  assert.ok(errors.scheduledEnd);
});

/* --------------------------------------------------------------------- faq */

test("FAQ answers need a real question and a real answer", () => {
  const errors = validateFaqInput({ question: "Where?", answer: "Yes", category: "nope" });
  assert.ok(errors.question);
  assert.ok(errors.answer);
  assert.ok(errors.category);
  assert.deepEqual(
    validateFaqInput({ question: "What time is Sunday service?", answer: "Sunday 08:20–10:30, West Africa Time.", category: "visiting" }),
    {},
  );
});

test("FAQ answers are grouped by category label", () => {
  const rows: Faq[] = [
    { id: "1", question: "Q1", answer: "A1", category: "giving", sortOrder: 1, status: "published", publishedAt: null, updatedAt: "" },
    { id: "2", question: "Q2", answer: "A2", category: "general", sortOrder: 2, status: "published", publishedAt: null, updatedAt: "" },
  ];
  const groups = groupByCategory(rows);
  assert.deepEqual(groups.map((group) => group.category), ["general", "giving"]);
});

/* -------------------------------------------------------------- testimonies */

test("a testimony cannot be sent without consent or without substance", () => {
  const errors = validateSubmission({ authorName: "A", body: "short", consentPublic: false });
  assert.ok(errors.authorName);
  assert.ok(errors.body);
  assert.ok(errors.consentPublic);
});

test("publishing requires consent and pastoral approval", () => {
  assert.equal(canPublish({ consentPublic: false, status: "approved" }), false);
  assert.equal(canPublish({ consentPublic: true, status: "submitted" }), false);
  assert.equal(canPublish({ consentPublic: true, status: "approved" }), true);
});

test("a private testimony never reaches a public list", () => {
  const rows = [
    { consentPublic: true, status: "published" as const },
    { consentPublic: true, status: "private" as const },
    { consentPublic: false, status: "published" as const },
  ];
  assert.equal(publicOnly(rows).length, 1);
});

/* ----------------------------------------------------------------- finance */

test("cedi amounts round-trip through integer pesewas", () => {
  assert.deepEqual(parseAmountToPesewas("150"), { pesewas: 15_000 });
  assert.deepEqual(parseAmountToPesewas("1,250.5"), { pesewas: 125_050 });
  assert.deepEqual(parseAmountToPesewas("GH₵ 20.25"), { pesewas: 2_025 });
  assert.ok("error" in parseAmountToPesewas("10.999"));
  assert.ok("error" in parseAmountToPesewas("0"));
  assert.ok("error" in parseAmountToPesewas("-5"));
});

test("amounts format the way the treasurer writes them", () => {
  assert.equal(formatGhs(15_000), "GH₵150.00");
  assert.equal(formatGhs(125_050), "GH₵1,250.50");
  assert.equal(formatGhs(5), "GH₵0.05");
});

test("receipt numbers are stable and traceable", () => {
  assert.equal(receiptNumber("2026-12-24", 7), "OECI-20261224-0007");
});

test("giving totals separate verified from unverified money", () => {
  const rows = [
    { amountPesewas: 10_000, category: "tithe", method: "momo", status: "verified" },
    { amountPesewas: 5_000, category: "offering", method: "cash", status: "recorded" },
  ] as const;
  const totals = summariseGiving([...rows]);
  assert.equal(totals.total, 15_000);
  assert.equal(totals.verified, 10_000);
  assert.equal(totals.unverified, 5_000);
  assert.deepEqual(totals.byCategory[0], { category: "tithe", amount: 10_000 });
});

test("the CSV export quotes commas and keeps two decimal places", () => {
  const row: GivingRecord = {
    id: "g1",
    donorName: "Mensah, Ama",
    donorPhone: "+233 53 415 5343",
    method: "momo",
    channelRef: null,
    amountPesewas: 15_000,
    currency: "GHS",
    category: "tithe",
    transactionRef: "MP240001",
    paidOn: "2026-12-24",
    status: "verified",
    verifiedAt: "2026-12-24T10:00:00.000Z",
    receiptNo: "OECI-20261224-0001",
    note: null,
    createdAt: "2026-12-24T10:00:00.000Z",
  };
  const csv = givingCsv([row]);
  assert.match(csv, /^Receipt,Date,Amount \(GHS\)/);
  assert.match(csv, /"Mensah, Ama"/);
  assert.match(csv, /,150\.00,/);
});

test("online giving is reported as unconfigured and live checkout stays off", () => {
  const status = providerStatus({});
  assert.equal(status.configured, false);
  assert.equal(status.liveCheckoutEnabled, false);
  assert.match(status.reason, /merchant account/i);
});

test("webhook signatures are checked in constant time against a timestamped body", () => {
  const secret = "test-secret-not-a-real-key";
  const body = JSON.stringify({ reference: "MP240001", amount: 15000 });
  const timestamp = 1_766_000_000;
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

  assert.deepEqual(verifyWebhookSignature({ secret, body, signature, timestamp, now: timestamp }), { ok: true });
  assert.equal(
    verifyWebhookSignature({ secret, body, signature, timestamp, now: timestamp + 600 }).ok,
    false,
  );
  assert.equal(
    verifyWebhookSignature({ secret, body, signature: "deadbeef", timestamp, now: timestamp }).ok,
    false,
  );
});

/* ------------------------------------------------------- weekday consistency */

test("stored service weekdays render as the day the church meets", () => {
  const sunday = WEEKLY_SERVICES.find((service) => service.key === "sunday-morning");
  const wednesday = WEEKLY_SERVICES.find((service) => service.key === "wednesday-midweek");
  assert.ok(sunday && wednesday);
  assert.equal(dayName(sunday.dayOfWeek), "Sunday");
  assert.equal(dayName(wednesday.dayOfWeek), "Wednesday");
  assert.equal(dayName(0), "");
  assert.equal(dayName(8), "");
});
