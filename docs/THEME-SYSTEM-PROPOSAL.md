# Theme system — revised design proposal

> **SUPERSEDED — read this first (2026-12-06).**
> This record predates the church's written confirmation of 2026-12-06 and is kept for
> audit history only. Two of its statements are now **wrong** and must not be relied on:
>
> 1. **The photographer's identity is unknown, and no attribution is guessed.** The church
>    has confirmed that the signature graphic is not the photographer's name and that it does
>    not know who made the portraits. No attribution is invented or published anywhere on the
>    site. Earlier drafts of this file speculated a studio name; that guess is retired and is
>    not recorded here.
> 2. **Permission is no longer outstanding.** The church has authorised publication of every
>    photograph it supplied. All twelve supplied files are accounted for in
>    `docs/premium-visual-review/PHOTOGRAPHS.md`, and ten are published.
>
> The current, authoritative records are `docs/ASSETS.md` and
> `docs/premium-visual-review/PHOTOGRAPHS.md`.

**Status:** proposal only. Nothing implemented, nothing merged, nothing deployed.
**Date:** 2026-12-04
**Supersedes:** nothing. Extends `docs/DESIGN-REQUIREMENT.md` with a dual-theme requirement.
**Review artefact:** live preview at port 4100 (`Theme review (light/dark)`), showing this token set working in
System, Light and Dark with a real page, real portrait, real form and real table.

---

## 0. What this document is

You asked for the design to support dark **and** light themes with automatic device-based selection, a visible
selector, remembered choice, and token-driven consistency — without changing layout, branding, navigation or content,
and without reintroducing the old cream/orange reference design.

This document specifies that system. It also answers the three discrepancies you raised, because two of them turn
out to be more serious than a wording problem.

**Read the discrepancies first (§1).** One of them — the missing database and original masters — changes what can
be promised, and I am not willing to let it sit inside a design document as a footnote.

---

## 1. The three discrepancies, answered

### 1.1 "Deployed the project" — this sentence does not exist in any report I wrote

I searched every document in the repository and every document in the archive you supplied.

| Search | Result |
| --- | --- |
| `grep -rn "Deployed the project"` across the repo (md/txt/json) | **0 matches** |
| Case-insensitive `deploy` in all 16 files in `docs/` | 20 lines, all of them *negative* — "no deployment", "do not deploy", "nothing pushed, merged or deployed" |
| `deploy` across every `.md` inside `overcomers-embassy-digital-platform.zip` | 7 lines, all *negative* — including `CHANGE-REPORT.md:134`: "No live website updated… No deployment, merge, or GitHub change" |
| Final line of `docs/REVIEW-REPORT.md` | "**Nothing has been merged, deployed or published.** G3 remains unapproved." |
| Final line of `docs/CORRECTION-REPORT.md` | "Awaiting explicit approval. **G3 remains unapproved.**" |

I cannot find the sentence, and I did not write it. It is possible it was produced by the interface or a summary layer
rather than by the report itself, but I will not claim to know where it came from — I only know it is not in the
documents.

**What I verified independently, so the answer does not rest on the absence of a string:**

| Check | Method | Result |
| --- | --- | --- |
| Vercel projects for this church | `list_projects` search `overcomers` | **0** |
| Vercel projects, search `embassy` | `list_projects` | **0** |
| Vercel deployments | every project on the account | only `nexus-academics-*` — a different application |
| GitHub deployments | `repos/…/deployments` | `[]` |
| GitHub environments | `repos/…/environments` | `total_count: 0` |
| Pull requests | `gh pr list --state all` | none |
| CI runs | `gh run list` | none |

**Conclusion: no deployment occurred. No commit, environment or URL exists, because nothing was deployed.**

The one thing that *is* real and deserves naming: `main` on GitHub is `64cf544`, a repository whose entire contents are a
39-byte README. The platform lives only on the unmerged branch `arena/56f524f6-…` at `add43bc`. So the honest statement
is not "it was deployed" — it is **"nothing is published anywhere, and the only working copy is an unmerged branch."**

### 1.2 The logo and photographs — you are right that the reports contradict each other

Two documents in `docs/` genuinely disagree, and I should name the disagreement before resolving it.

| Document | Date | Claim |
| --- | --- | --- |
| `CORRECTION-REPORT.md` §11 item 3 | early | "**Original logo and photographs** — not in the repository; please re-supply." |
| `ASSET-PLACEMENT-PLAN.md` §4.1 | later | Mark **placed** at `public/images/logo/oeci-mark-official.png`, "byte-identical, not re-encoded" |
| `REVIEW-REPORT.md` §6 | latest | Portraits present, credits rendered, originals hash-match uploads |

Both were true when written. The first was written before the assets were supplied and placed; the second and third
describe the state after. **I should have marked the earlier item resolved instead of leaving a live "please re-supply"
instruction in a document you were asked to read.** That is my error, not a contradiction in the facts.

**What is actually on disk right now, verified byte-level in this session:**

| Asset | Dimensions | Aspect | Size | SHA-256 (stem) |
| --- | --- | --- | --- | --- |
| `public/images/logo/oeci-mark-official.png` | 96 × 114 | 0.842 | 10.6 KB | `9d9b92cd93c9fd03…` |
| `public/images/people/head-pastor-portrait.webp` | 611 × 836 | 0.7309 | 28 KB | — |
| `public/images/people/head-pastor-secondary.webp` | 646 × 876 | 0.7374 | 71 KB | — |
| `public/images/people/head-pastor-tertiary.webp` | 623 × 819 | 0.7607 | 72 KB | — |

The logo is a valid PNG with IHDR `96×114`; all three portraits are valid WebP with RIFF/WEBP magic. The three aspect
ratios match the three studio originals exactly (611×836, 646×876, 623×819), which confirms they are uncropped. I also
opened the tertiary portrait visually: the photograph is intact and complete. **Nothing is missing.**

### 1.3 What *is* missing — and it matters

While verifying §1.2 I found that the workspace was reset between my last turn and this one:

| Item | State |
| --- | --- |
| `data/pglite` | **absent** — the entire development database is gone (was 1136 files) |
| `private-assets/` | **absent** — original studio PNGs, plus `previews/` |
| Original masters (`studio-01-yellow.png`, `-02-green.png`, `-03-blue-check.png`) | **absent from the whole filesystem** |
| Uploaded reference copies (`/tmp/arena-coding-uploads`) | **6 screenshots only** — the portrait PNGs are not among them |
| Source code, `docs/`, `public/` | **present and intact** |

I can tell the database was fresh rather than emptied, because the rules I operate under say never to delete
`data/pglite`, and I did not. It was reset by the environment.

**Consequences, stated plainly:**

1. **The three sermon drafts I created last turn no longer exist in any database.** I can recreate them from
   `seed.ts`, which still holds the full transcribed text — but they are not currently in a database, and I have not
   recreated them because that would mean writing to a database, which this turn forbids.
2. **There is now exactly one copy of each approved portrait — the WebP derivatives in `public/`.** The originals are
   gone. They are published at full aspect ratio and the derivatives are 1:1 with the originals, so nothing is visibly
   lost — but if a derivative is ever damaged or a larger export is needed, **the source no longer exists here**. This
   is worth fixing before any deployment. I am not going to quietly absorb it.
3. The derivatives were produced from those originals with `fit:"inside"`, no upscale, no crop, no recolour — so their
   fidelity to the approved artwork is intact. That part still holds.

**Recommendation:** re-supply the three studio originals to `private-assets/` when convenient. It is not blocking the
theme work, and it does not change what is published today.

---

## 2. The theme system

### 2.1 The one rule

> **A page never names a colour. A page names a role.**
> Roles are resolved to colours by the active theme, in one file.

Today the opposite is true, and this is the real work:

| Pattern | Occurrences | Problem under a theme switch |
| --- | --- | --- |
| `text-white` / `text-white/60` / `text-white/40` … | **100** | Stays white on a white background → invisible text |
| `bg-white` | **47** | Stays white on a white background → invisible cards |
| Raw hex in `.tsx` (`#070B16`, `#f7f5f0`, `#16233d`, `#2a3142`, `#9aa0ac`, `#b42318`) | **37** | Ignores the theme entirely |
| `bg-white/[0.05]`-style translucency | 11 | Assumes a dark backdrop |
| `text-ink` / `text-stone` / `border-line` | 277 / 359 / 86 | Already tokenised — these are fine and stay |

So the claim "the site is token-driven" is **partly** true. The component classes (`.card`, `.btn`, `.field-input`,
`.prose-sacred`) are token-driven and easy. The page-level overrides are not, and there are ~200 of them across
roughly 20 files. That is the honest scope, and §6 is a budget for it.

### 2.2 Token roles — the complete set

One token vocabulary, two value sets. Nothing else may be invented.

| Role | Purpose | Dark | Light |
| --- | --- | --- | --- |
| `--bg` | page background | `#070b16` | `#ffffff` |
| `--surface` | cards, panels, nav | `#0f1a2e` | `#f7f8fa` |
| `--surface-2` | raised, hover, chips | `#16233d` | `#eef1f5` |
| `--text` | body copy | `#f2f4f8` | `#101828` |
| `--text-muted` | secondary copy | `#a8b0c0` | `#5a6274` |
| `--accent` | gold **fill** (buttons, rules) | `#c8a45c` | `#c8a45c` |
| `--accent-soft` | gold hover | `#e4ce9b` | `#e4ce9b` |
| `--accent-text` | gold used **as text** | `#c8a45c` | `#7a5c1e` |
| `--on-accent` | text on gold fill | `#070b16` | `#101828` |
| `--border` | decorative rules | `#263349` | `#e2e5ea` |
| `--border-strong` | form control outlines | `#566a90` | `#8b93a1` |
| `--placeholder` | input placeholder | `#8892a6` | `#687080` |
| `--danger` / `--success` | state | `#f97066` / `#5fd39a` | `#b42318` / `#046c4e` |
| `--focus` | focus ring | `#e4ce9b` | `#9d7c37` |
| `--selection` / `--selection-text` | `::selection` | `#c8a45c` / `#070b16` | `#e4ce9b` / `#101828` |
| `--overlay` | scrims, mobile menu | `rgb(7 11 22 / .82)` | `rgb(16 24 40 / .55)` |

Invariant across themes — and this is what satisfies your point 6: the type ramp (`Playfair`/`Inter`), the scale, the
spacing, the radius, the motion, the layout grid, the navigation structure, the copy. **Only the palette block differs.**

### 2.3 Why `--accent` and `--accent-text` are separate tokens

This is the one place where a naive "same gold in both themes" would fail accessibility, and I would rather show the
measurement than assert it.

| Pair | Ratio | WCAG AA text (4.5:1) |
| --- | --- | --- |
| gold `#c8a45c` as text on dark `#070b16` | **8.35** | pass |
| gold `#c8a45c` as text on light `#ffffff` | **2.35** | **fail** |
| `#7a5c1e` as text on light `#ffffff` | **6.22** | pass |
| ink `#070b16` on gold fill `#c8a45c` | **8.35** | pass |

Gold is a dark-theme text colour, not a light-theme one. So gold stays **identical as a fill** in both themes — buttons,
rules, marks look the same — while gold used as *text* on a light background uses a darkened tone of the same hue. The
identity is preserved; the legibility is not sacrificed. The alternative — keeping `#c8a45c` as light-theme text —
would ship unreadable eyebrows, links and badges.

### 2.4 Automatic selection, and the no-flash requirement

System mode follows the device with a CSS media query, which is what makes it work **before** JavaScript loads. The
selector overrides it via `data-theme` on `<html>`, set by one inline script in `<head>` that reads `localStorage`
before first paint. Get that order wrong and a dark-mode visitor sees a white flash on every navigation — on a church
site at night, that is jarring.

**The blocker:** `src/middleware.ts` issues `script-src 'self' 'nonce-…' 'strict-dynamic'` with no `'unsafe-inline'`.
An inline bootstrap script will be blocked unless it carries that per-request nonce, which means the theme script must
be rendered from a Server Component reading `headers().get("x-nonce")`. **No CSP weakening is proposed.** If the nonce
route proves awkward, the fallback is a tiny external `/theme.js` with `strategy="beforeInteractive"` — but that risks a
one-frame flash, so the nonce route is preferred.

Storage: `localStorage` key `oeci-theme`, values `system` | `light` | `dark`. Selecting System **removes** the key rather
than writing `"system"`, so the absence of the key is the default and a cleared browser correctly returns to device
behaviour. Preference is per-browser, not per-account — deliberately, because this is a display preference, not data.

One detail worth stating: the current `viewport` export sets `themeColor` to `#070B16` for **both** light and dark
`prefers-color-scheme` queries. That paints the mobile browser chrome near-black even for a light-mode visitor. It must
become theme-aware, and it is a one-line fix in `src/app/layout.tsx`.

### 2.5 The selector itself

A three-state segmented control, not a toggle. A toggle can only express two states and has no way to return to
"follow my device" without a hidden third affordance — which is exactly your point 3.

- Rendered in the site header, the auth layout and the member portal shell — the same component in all three.
- `role="group"` with `aria-label="Colour theme"`; each button is a real `<button>` carrying `aria-pressed`.
- Reachable by keyboard, uses the shared `--focus` ring, minimum 30 px tall inside a 44 px touch target.
- On mobile it collapses into the menu panel but keeps its three states.
- It is a client component; it renders nothing but the control, so it adds no layout shift to the server-rendered page.

### 2.6 Where the light theme must *not* go

You said not to reintroduce the cream/orange reference design. Recording the boundary explicitly, because the current
`--color-parchment: #fbf9f4` and `--color-mist: #f5f3ee` are **warm creams** — they are exactly the thing to leave behind.

- Surfaces are **cool neutral**: `#ffffff`, `#f7f8fa`, `#eef1f5`. No cream, no beige, no parchment.
- `--color-parchment` and `--color-mist` are **retired** as surface values. `mist` survives only as an alias if a
  component needs a neutral chip, and it is remapped to `#eef1f5`.
- No orange. Gold remains `#c8a45c` — it is the identity and it does not shift.
- The homepage hero stays **dark navy in both themes**. It is a photographic/typographic brand moment, and a white hero
  would read as a different church. Its internal text stays light-on-dark through a scoped `--on-dark` role, not by
  hardcoding `text-white`.

---

## 3. Accessibility verification — measured, not asserted

Contrast computed with the WCAG 2.1 relative-luminance formula. Ratios are exact.

**Passing as designed**

| Pair | Ratio | Need | |
| --- | --- | --- | --- |
| body `#f2f4f8` on dark `#070b16` | 17.85 | 4.5 | pass |
| muted `#a8b0c0` on dark bg / surface | 9.02 / 7.98 | 4.5 | pass |
| gold `#c8a45c` on dark bg / surface | 8.35 / 7.39 | 4.5 | pass |
| body `#101828` on light `#ffffff` / `#f7f8fa` | 17.75 / 16.70 | 4.5 | pass |
| muted `#5a6274` on light `#ffffff` / `#f7f8fa` | 6.12 / 5.75 | 4.5 | pass |
| `#7a5c1e` accent-text on light `#ffffff` / `#f7f8fa` | 6.22 / 5.85 | 4.5 | pass |
| ink on gold fill (both themes) | 8.35 | 4.5 | pass |
| `--danger` light `#b42318` / dark `#f97066` | 6.57 / 7.05 | 4.5 | pass |

**Four failures found in the current tokens — these are fixes, not preferences**

| # | Finding | Ratio | Fix |
| --- | --- | --- | --- |
| A | `--color-gold-deep #9d7c37` as text on white | **3.91** | exposed as `--accent-text` = `#7a5c1e` → 6.22 |
| B | `.field-input::placeholder #9aa0ac` on white | **2.63** | `--placeholder` = `#687080` → 4.98 |
| C | `.field-input` border `--color-line #e3ded2` vs white | **1.2–1.4** | `--border-strong` = `#8b93a1` → 3.09 (WCAG 1.4.11 requires 3:1 for control boundaries) |
| D | `--color-stone #6c7180` on dark `#070b16` | **4.04** | dark `--text-muted` = `#a8b0c0` → 9.02 |

Finding **C** is the one that matters most: the input borders are currently ~1.3:1, so form fields are already
borderline for low-vision users *today*, in the existing single theme. The theme work is a good moment to fix it rather
than ship it twice.

Also specified: focus ring ≥ 3:1 against its background in both themes (`#e4ce9b` dark 12.73, `#9d7c37` light 3.91);
`color-scheme` set per theme so native scrollbars, date pickers and autofill match; `::selection` defined per theme, since
the current rule is hardcoded to the light palette; `prefers-reduced-motion` untouched and still honoured.

**Deliberately not doing:** `prefers-contrast` / forced-colours tuning is out of scope for this pass. It is a real
requirement for some users and I would rather name it as a follow-up than pretend the matrix is complete.

---

## 4. Image presentation in both themes

The portraits are mid-grey studio backgrounds on a neutral seamless. Consequences:

- **Dark theme:** the grey ground reads slightly bright against `#070b16`. Accepted — it looks like a print on a dark
  wall, and it is what the first approved placement already does.
- **Light theme:** it sits naturally on `#f7f8fa`. No change needed.
- **Frames:** `1px solid var(--border)` and `border-radius: var(--radius-card)`, identical in both themes.
- **Never** filter, tint, desaturate, blend, or add a gradient over a portrait to "match" a theme. The photograph is the
  artwork. A theme switch must not alter a single pixel of it.
- The studio watermark remains visible in both; the caption ("Overcomers Embassy Church International") is
  `--text-muted`, passing in both themes.
- No `object-fit: cover` anywhere on a portrait — full aspect ratio only, as already verified (0 occurrences).
- Hero imagery, if any is ever added, gets a scrim from `--overlay`, not a hardcoded black gradient.

---

## 5. Application across the three surfaces

Same tokens, same selector, three shells. This is your point 7, and the reason it is cheap is that the shells are few.

| Surface | Shell | Notable theme work |
| --- | --- | --- |
| Public website | `src/app/(site)/layout.tsx`, `site/header.tsx`, `site/footer.tsx` | header currently hardcodes `#070B16` and `border-white/10`; footer is `text-white` ×13; hero keeps a dark scoped role |
| Authentication | `src/app/(auth)/layout.tsx` | left brand panel is intentionally dark in both themes (`bg-ink`, radial `#16233d→#070b16`); right panel must follow the theme. This is the most visible mixed-surface case |
| Member experience | `src/components/portal/shell.tsx`, `src/app/portal/layout.tsx` | hardcodes `bg-[#f7f5f0]`, `bg-white`, `bg-mist`, `bg-ink/40` overlay; sidebar, sticky bar and scrim all move to tokens |
| Admin | `src/app/admin/layout.tsx` (shares portal shell) | inherits the portal treatment — no separate work |

The auth layout is worth a decision from you: **keeping its brand panel dark in light mode** is deliberate (it is the
brand moment, like the hero). If you would rather it flip, that is a small change, but say so — otherwise it stays dark.

---

## 6. Scope, and what could go wrong

**The scale, honestly:** ~200 hardcoded colour instances across roughly 20 files, with `app/(site)/page.tsx` (7 `bg-white`,
24 `text-white`, 11 hex) and `components/portal/shell.tsx` (4, 2, 2) the heaviest. It is mechanical work, not design work,
but it is not a 30-minute change and it touches the homepage, so visual regression is the real risk.

**Proposed sequence** — each step independently reviewable, none of which changes layout:

1. Add the token block to `globals.css` (dark = today's values; light = new). Nothing consumes it yet. **Zero visual change.**
2. Convert the component classes (`.card`, `.btn-*`, `.chip`, `.field-*`, `.prose-sacred`, `.data-table`) to roles. Small,
   contained, high leverage — this alone converts most of the site.
3. Convert the three shells (site header/footer, auth, portal). Now the chrome follows the theme.
4. Sweep page bodies, worst-first: `page.tsx`, `about`, `academy`, `sermons`, `contact`, then the rest.
5. Add the selector + nonce-aware inline script; make `themeColor` theme-aware.
6. Verify: both themes × 8 representative routes, contrast spot-check, focus order, keyboard traversal, and a
   no-flash check on a hard reload in each of the three modes.

**What I would want you to look at before step 1:** the preview. Particularly (a) whether the light theme reads as
"elegant neutral" rather than "washed out", (b) whether the gold-as-text tone `#7a5c1e` is still recognisably the church's
gold, and (c) whether the dark hero should stay dark in light mode.

---

## 7. Decisions I need from you

| # | Decision | Why it blocks |
| --- | --- | --- |
| 1 | Approve the token set in §2.2, especially `--accent-text` `#7a5c1e` for gold-as-text in light mode | It is the only visible departure from "identical gold"; without it, light-mode gold text fails AA |
| 2 | Dark hero and dark auth brand panel — keep in both themes, or flip with the theme? | Changes two of the most visible surfaces |
| 3 | May the input borders and placeholders be corrected (§3 C, B)? They fail today, in one theme | Fixing them now costs one line each; leaving them ships a known AA failure twice |
| 4 | Approve the nonce-aware theme script in `<head>` (§2.4) to avoid a flash, with no CSP relaxation | Alternative is a brief white flash for dark-mode visitors |
| 5 | Re-supply the three portrait originals to `private-assets/` (§1.3) — not blocking, but the only copies are now derivatives | Protects the artwork against loss |
| 6 | Should the three sermon drafts be recreated in a database when writing is permitted again? `seed.ts` still holds the text | They exist as source, not as data, after the reset |

---

## 8. Standing statement

**Nothing has been implemented, deleted, merged or deployed.** No database was written — the database is in fact absent
and I have not created one. No file in the application has been changed by this turn: `globals.css`, every `.tsx` file
and every asset are exactly as they were. This document and the preview in `/tmp/themepreview` are the only new artefacts.

G3 remains unapproved. The theme system is a proposal awaiting your review.
