# Information still needed from the church

> **SUPERSEDED — read this first (2026-12-06).**
> This record predates the church's written confirmation of 2026-12-06 and is kept for
> audit history only. Several of its statements are now **wrong** and must not be relied on:
>
> 1. **The photographer's identity is unknown, and no attribution is guessed.** The church
>    has confirmed that the signature graphic is not the photographer's name and that it does
>    not know who made the portraits. No attribution is invented or published anywhere on the
>    site. Earlier drafts of this file speculated a studio name; that guess is retired and is
>    not recorded here.
> 2. **Permission is no longer outstanding.** The church has authorised publication of every
>    photograph it supplied. All twelve supplied files are accounted for in
>    `docs/premium-visual-review/PHOTOGRAPHS.md`, and ten are published.
> 3. **Permission is confirmed — nothing is outstanding.** The church has authorised publication
>    of the content and photographs it supplied. There is no pending church review, no unmet
>    approval and no consent still to obtain. Wherever this file speaks of permission being
>    outstanding, pending, "to be obtained" or awaiting church review, it is describing an earlier
>    position and is wrong now. The environment gate in `src/middleware.ts` is an operational
>    build flag, not a permission request.
>
> 4. **Anything the church never supplied stays unpublished — and that is not an approval.**
>    A biography, statement of faith or giving channel that has not been sent is absent because
>    there is nothing truthful to show, not because it is queued for approval.
>
> The current, authoritative records are `docs/ASSETS.md` and
> `docs/premium-visual-review/PHOTOGRAPHS.md`.

This is the historical checklist. Use the publication notes below for current guidance.
Keep unconfirmed items in the editorial workflow, not in public content.

## Brand & identity

- [ ] **High-resolution official logo** (SVG or PNG, ideally 2000px+). The supplied image is a
      cropped reference; the current mark is an interim reconstruction that preserves the
      composition and proportions but is not the original artwork.
- [ ] Confirmation of the exact wordmark spelling and capitalisation.
- [ ] Any brand colour or typography guidelines.
- [ ] Preferred photography of the church, congregation and leadership, with usage permission.

## Leadership

- [ ] Approved biography of **Prophet Robert Darko Frimpong** — calling, ministry history,
      family, years of service.
- [x] ~~**Written permission from the portrait studio**~~ — **not required and not sought.** The
      church has authorised publication of the photographs it supplied, and has instructed that no
      photographer be named. The name above is retired and is not the photographer's. Portraits are
      cleared for publication; the remaining gate is an operational build flag.
- [ ] Official portrait photographs (high resolution).
- [ ] Any approved quotations or a short welcome message from the Head Pastor.
- [ ] Names and roles of other pastors, elders and department leaders who may be listed.
- [ ] Written approval for anything published about a leader.

## Beliefs & doctrine

- [ ] Official **vision** statement.
- [ ] Official **mission** statement.
- [ ] Core values.
- [ ] Full **statement of faith** / what we believe.
- [ ] Church history and founding story.
- [ ] The official meaning/teaching behind the motto **"WE ARE ON TOP"**.

## Locations & services

- [ ] Headquarters street address and **GPS coordinates** (decimal degrees).
- [ ] Every branch: name, address, GPS coordinates, phone, email, resident pastor.
- [ ] Service days and times per branch, and the correct timezone for each.
- [ ] Midweek services, prayer meetings, first-timers' class, children's church details.
- [ ] Directions and parking notes.

## Ministries & programmes

- [ ] Official list of ministries and departments, with leaders and contacts.
- [ ] Annual programme calendar — conventions, conferences, crusades, outreach.
- [ ] Any recurring events that should appear on the site.

## Media

- [ ] Official YouTube channel URL (and whether live streaming is used).
- [ ] Official Facebook, Instagram, TikTok, X accounts.
- [ ] Podcast / audio platform links.
- [ ] Permission and files for published sermon recordings, or links to an existing archive.

## Giving

- [ ] Church-approved giving methods (bank, mobile money, in-person).
- [ ] Exact account names and details, **plus written approval to publish them**.
- [ ] Whether online giving will be offered in future.

## Contact

- [ ] Official telephone number(s) and WhatsApp line.
- [ ] Official email addresses (general, prayer, giving, media).
- [ ] Postal address and office hours.
- [ ] Who should receive contact form messages.

## Governance & policy

- [ ] Confirmation of who holds SUPER ADMIN and how many administrators there should be.
- [ ] Legal review of the privacy notice and terms of use (both are working platform documents).
      This is a legal-review step for the platform's own text, not a church permission or
      publication-approval step: publication is already authorised.
      **This reminder is internal only.** Neither page shows a public banner about it: the terms
      page used to open with "About these terms … should receive appropriate legal review before
      the website is launched publicly", and that notice was removed because it described the
      drafting process to visitors rather than stating the terms. The substantive terms are
      unchanged, and no page claims that legal review has taken place.
- [ ] Data retention expectations for prayer requests and member records.
- [ ] Domain, hosting and database ownership details, to be held by the church.

## Site publication notes — 2026-12-28

- Keep biography drafts, the unwritten history and approved-beliefs gaps, and
  the provisional Word of Faith expression here or in the editorial reviews,
  not in the public pages, navigation or footer. List additional locations and
  ministries only after their records are verified and published. The Sakumono
  headquarters and Plus Code are confirmed; add a postal address only if the
  church supplies one.
- No guest minister for the 31st Night Service is verified in the repository.
  Check the published event's summary, promotion headline and linked poster
  together before any public claim. The confirmed date, time and venue do not
  depend on approval of a guest list.
- The December 13 website tour is a recording of an earlier version. Keep the
  written guides current and review the recording before presenting it as a
  walkthrough of any newer menus or About content.
- Academy sample lessons and their assessments are demonstrations. Have the
  church publish approved teaching separately; a sample's publication flag
  does not establish doctrinal approval.
- Keep names, scores and recognition notices behind member sign-in. The ranking
  preference and the Head Pastor's approval of a cycle are not consent for open
  web publication. Review existing free-text public announcements and any
  previously cached or indexed content during release approval.
- The website's prayer and privacy wording describes application controls only.
  Treat the [documented database exposure](reviews/production/database-audit.md)
  as a release blocker until containment is verified and a recoverable
  production backup is demonstrated. See the [containment runbook](security/incident-containment.md).
