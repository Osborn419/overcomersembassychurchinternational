# Visual Redesign Requirement — recorded, not started

**Status:** RECORDED · NOT STARTED · NO WORK AUTHORISED
**Recorded:** 2026-12-03
**Owner of the design specification:** the external chat model (not this branch)
**Recorded against:** the project working tree at the date above

This document exists so the requirement is not lost and so nobody starts the
work early or in the wrong order. It records *what was asked* and *what the
approved specification must respect*. It deliberately does **not** contain the
design itself — that is being produced by the chat model, and writing a rival
spec here would create exactly the conflicting-implementation problem this
project has been avoiding.

---

## 1. What was asked

Raise the platform to the standard of an international ministry, using
**https://shiloh2026.org/ as a visual reference**, while keeping an **original
design** and adding functionality the reference does not have. The target is a
premium international church platform — explicitly **not** a generic church
template.

Hard limits stated with the request:

- Do not create a competing project.
- Do not redesign the existing branch prematurely.
- Do not deploy anything.
- Do not interrupt or abandon the authorised security remediation.
- Integrate only after the chat model's specification is approved, through a
  **controlled development phase**.

Nothing in the repository has been changed in pursuit of this. The current UI is
untouched, as it was asked to be.

---

## 2. What the reference actually does (analysis input, not a template)

Read directly from the live page. These are transferable *principles*; the
execution must be ours.

**Composition and pacing**

- A cinematic entry sequence — a full-bleed intro with the mark, a single verse
  set at large display scale, and a skip affordance for anyone who wants none of it.
- Alternating rhythm: full-bleed image, then quiet typographic block, then
  programme, then form. Nothing is a uniform card grid.
- Editorial numerals (`01 / 02 / 03`) used as structure, not decoration.
- Generous vertical space; text blocks capped at a comfortable measure.

**Type**

- One high-contrast display face carrying enormous scale (the verse, section
  headings) against a plain sans for body. The display face does the emotional
  work; the sans stays invisible.

**Imagery**

- Documentary photography of real congregation and ministry — never stock.
- Duotone/colour-washed treatments (red, blue, sepia) to unify unrelated photos.
- A wide gallery strip at the end as evidence of a real, living church.

**Function that earns "international ministry"**

- A live countdown to the next service with a timezone switch (`WAT` / `My time`).
- A full programme: nine services across six days, each with a calendar link.
- "Connect from anywhere": in person, viewing centre, online, radio — with the
  **multi-language** dimension made explicit.
- A viewing-centre finder with city/country/language filters.
- Prayer *and* testimony intake as a first-class, well-designed flow.
- A resources/downloads block, and an FAQ written as real answers.
- A media centre with player states (off air / up next / live).
- A persistent "leave a message" contact affordance.

**What we must not copy**

The layout ideas are transferable; the identity is not. No reuse of their
photography, logo, typeface licensing, copy, colour palette, section order as a
whole, or brand language. "Original design" is a requirement, not a preference.
The reference is inspiration for *quality*, and a benchmark to exceed.

---

## 3. Current baseline this will evolve (do not replace)

The existing system is coherent already; the redesign must evolve it, not discard it.

| Element | Current state |
| --- | --- |
| Framework | Next.js 15.5.29 (App Router), React 19, Tailwind CSS 4 |
| Tokens | `src/app/globals.css` `@theme`: `ink #070b16`, `navy`, `mist`, `parchment`, `gold #c8a45c`, `gold-soft`, `gold-deep`, `stone`, `line` |
| Type | Playfair Display Variable (display), Inter Variable (sans) — self-hosted via Fontsource |
| Components | `src/components/ui` (Badge, Notice, SectionHeading, AwaitingConfirmation…), `brand/logo.tsx`, `site/` header, footer, `admin/`, `forms/` |
| Surfaces | 20 public routes, 11 member routes, 16 admin routes (47 total, smoke-verified) |
| Security-coupled UI | AwaitingConfirmation / PendingBadge honesty pattern; prayer visibility labels; recognition approval states |

The gold-on-navy identity and the *honesty pattern* (unconfirmed church content is
visibly marked, never dressed up to look official) are assets. A redesign that
makes placeholder content look authoritative would be a regression, not an upgrade.

---

## 4. Protected — must survive the redesign intact

- Project architecture and the existing branch (no second project, no rewrite).
- Every existing feature and requirement, including this list.
- **The actual supplied church logo and photographs** — not reconstructions, not stock.
- Teaching Academy (`/academy`, `/portal/academy`, attempts, results).
- Monthly leaderboard and the collect → prepare → approve → publish recognition flow.
- Head Pastor administration, including the single protected owner model
  (`src/lib/governance.ts`).
- AI Assistant and Human Support Centre.
- Prayer privacy rules: the "especially private / Head Pastor only" distinction and
  its audit trail must remain visible and truthful in any new visual language.

---

## 5. Blocking dependencies — cannot start until resolved

These are not design opinions; the work cannot be done to this standard without them.

1. **Official high-resolution logo is still missing.** `src/components/brand/logo.tsx`
   is a geometric *reconstruction* from a cropped reference, and
   `docs/CONTENT-CHECKLIST.md` still lists the 2000px+ original as outstanding.
   A premium identity cannot be built on a rebuilt mark.
2. **No supplied photography exists in the repository.** The reference's quality
   rests almost entirely on real documentary photography of the congregation.
   Fabricated or stock imagery is excluded by the project's no-invention rule, so
   a photo-led design is not possible until the church supplies images.
3. **The approved design specification from the chat model** has not been received.
4. **Brand decisions that only church leadership can make:** whether gold/navy is
   confirmed, the official typographic voice, and approval of any new colour or
   motif.

If (1) and (2) remain unresolved, the controlled phase must be scoped to a
typography/spacing/component refinement that does not depend on photography —
and that decision belongs to the Head Pastor, not to the build.

---

## 6. Constraints the approved specification must honour

- **Originality.** No reproduction of the reference's identity, assets, or copy.
- **No invented content.** No stock photography presented as our congregation, no
  fabricated statistics, no testimonials, no "since 19xx" claims without a source.
- **Honesty is a design constraint.** Unverified content stays visibly marked.
- **Accessibility is not a phase-2 nicety** — WCAG 2.2 AA, keyboard-complete,
  reduced-motion honoured, and specifically checked on mobile, since the
  congregation browses on phones. The reference's cinematic intro must degrade to
  a plain, fast page rather than gate access.
- **Performance budget.** No regression from the current build; images served
  responsively; the display face must not block first paint.
- **Security is not traded for polish.** The CSP in `src/middleware.ts` restricts
  `media-src` to `'self'` and `frame-src` to self/OSM/Google. Any embedded video,
  map or third-party widget the redesign introduces needs a CSP change — and that
  is a reviewed security decision, not a styling detail.
- **The service worker and caching rules stay as hardened in Phase 1** — no
  redesign may reintroduce caching of `/portal`, `/admin`, `/account`, `/login`.
- **Mobile-first.** Most of the congregation will meet this on a phone on mobile data.

---

## 7. Proposed sequencing (for approval — not started)

Security first, then design. The redesign must not open a window in front of
unfinished remediation.

| Phase | Content | Entry condition |
| --- | --- | --- |
| Phase 1 | Security remediation steps 1.1–1.6 | **Done** (commit `378b30c`, local) |
| Phase 2 | Member password recovery, email abstraction, owner MFA + recovery codes | Explicit **G3** approval |
| Phase 3 | Remaining inspection risks (RLS, rate limiting, monitoring, backups) | After Phase 2 |
| **D** | **Visual redesign integration** — controlled, staged, reversible | Approved design spec **and** Phase 1 signed off **and** logo/photography supplied |

Suggested shape of Phase D, so "controlled" means something concrete:

- **D0 — Design system only.** Tokens, type scale, spacing, motion, and the UI
  primitives. No page rebuilt. Reviewable in isolation.
- **D1 — One page, end to end.** The home page, as a complete proposal.
- **D2 — Public surfaces**, page by page, each reviewed before the next.
- **D3 — Member portal and Teaching Academy.**
- **D4 — Admin.** Conservative: clarity and density over spectacle.
- **D5 — Accessibility, performance and regression pass** across all 47 routes,
  plus the smoke suite and a visual review on a real phone.

Each step should be a separate, revertible commit on this branch, with the
existing test and smoke suites green before the next one starts.

---

## 8. Open questions for the Head Pastor / leadership

1. Are the current gold-and-navy identity and the Playfair/Inter pairing confirmed,
   or open to change?
2. Will official photography be supplied — and who approves images of the congregation?
3. Is the goal a *campaign* presentation (like the reference, built around one event)
   or a *standing church* presentation? They need different structures.
4. Should the AI Assistant and Human Support Centre be visible on the home page, and
   how prominently?
5. Which languages, if any, should the interface support? The reference signals
   international reach through translation; ours currently does not.

---

## 9. Standing instruction

Until the approved specification arrives and the security phases are signed off:

**do not redesign, restyle, restructure or deploy.** Recording this requirement is
the whole of the current task.
