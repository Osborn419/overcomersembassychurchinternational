/**
 * The assistant must read the church's published programme calendar.
 *
 * These tests exist because it did not: the briefing was built from the static
 * confirmed overlay alone, so a programme published through /admin/events was
 * invisible to the assistant while it was visible on /events.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import type { EventRecord } from "../content";
import { mergeProgrammes } from "../programmes";
import { buildSystemPrompt, SYSTEM_PROMPT } from "./policy";
import { buildKnowledgeBase } from "./knowledge";

function event(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    id: "22222222-2222-4222-8222-222222222222",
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

test("a programme published in the admin reaches the assistant", () => {
  const list = mergeProgrammes({ events: [event()], confirmed: [], from: "2026-12-01" });
  const prompt = buildSystemPrompt(list);
  assert.match(prompt, /Watchnight Service/);
  assert.match(prompt, /31 December 2026/);
  assert.match(prompt, /21:00/);
  assert.match(prompt, /JWPW\+398, Sakumono/);
});

test("an unpublished or draft programme never reaches the assistant", () => {
  const draft = event({ slug: "hidden", title: "Hidden Draft", contentStatus: "placeholder" });
  const list = mergeProgrammes({ events: [draft], confirmed: [], from: "2026-12-01" });
  const prompt = buildSystemPrompt(list);
  assert.equal(prompt.includes("Hidden Draft"), false);
  assert.match(prompt, /No programme dates are currently published or confirmed/);
});

test("the static prompt keeps every rule and the programme section", () => {
  assert.match(SYSTEM_PROMPT, /Never invent/i);
  assert.match(SYSTEM_PROMPT, /ONLY from the FACTS/i);
  assert.match(SYSTEM_PROMPT, /=== PROGRAMMES/);
});

test("a confirmed date is briefed alongside published ones", () => {
  // A fixed window, so the assertion does not depend on the machine's clock.
  const list = mergeProgrammes({
    confirmed: [
      {
        slug: "pastor-appreciation-sunday",
        title: "Pastor Appreciation Sunday",
        date: "2026-12-13",
        note: "A Sunday set aside to honour the Head Pastor.",
        timeNote: "Service time not yet supplied.",
      },
    ],
    from: "2026-01-01",
  });
  const prompt = buildSystemPrompt(list);
  assert.match(prompt, /Pastor Appreciation Sunday/);
  assert.match(prompt, /13 December 2026/);
});

test("the knowledge base accepts the merged list without losing the rest", () => {
  const list = mergeProgrammes({ events: [event()], confirmed: [], from: "2026-12-01" });
  const base = buildKnowledgeBase(list);
  assert.match(base, /Watchnight Service/);
  assert.match(base, /=== GIVING ===/);
  assert.match(base, /biography/i);
});
