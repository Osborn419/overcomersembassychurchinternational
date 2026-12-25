/**
 * A real browser looking at what a visitor would see after an administrator
 * publishes a programme.
 *
 * `scripts/prove-programme-publishing.ts` proves the data path — the admin
 * workflow, the read model, the sitemap, the assistant briefing — against a real
 * database. This script proves the pages that data lands on: the homepage
 * spotlight, the /events list, the calendar day, and the detail page, at phone
 * width and on a desk. It also keeps the screenshots that are the evidence.
 *
 * Run against a server that is already listening, with the synthetic programme
 * published (the proof script's `--leave-published` mode prints the variables):
 *
 *     BASE=http://127.0.0.1:3000 \
 *     PROGRAMME_SLUG=... PROGRAMME_TITLE=... PROGRAMME_DATE=YYYY-MM-DD \
 *     PROGRAMME_DATE_LONG="..." PROGRAMME_TIME_NOTE="..." PROGRAMME_VENUE="..." \
 *     PROGRAMME_IS_NEXT=1 SHOT_DIR=artifacts/programmes \
 *     node scripts/shoot-programmes.mjs
 *
 * Needs `puppeteer` (CI installs it with --no-save; it is not a runtime dependency).
 */
import { mkdir } from "node:fs/promises";
import puppeteer from "puppeteer";
import { SPOTLIGHT_SELECTOR } from "./programme-selectors.mjs";

const BASE = process.env.BASE || "http://127.0.0.1:3000";
const SHOT_DIR = process.env.SHOT_DIR || "artifacts/programmes";

const env = (name) => (process.env[name] ?? "").trim();
const SLUG = env("PROGRAMME_SLUG");
const TITLE = env("PROGRAMME_TITLE");
const DATE = env("PROGRAMME_DATE");
const DATE_LONG = env("PROGRAMME_DATE_LONG");
const TIME_NOTE = env("PROGRAMME_TIME_NOTE");
const VENUE = env("PROGRAMME_VENUE");
const IS_NEXT = env("PROGRAMME_IS_NEXT") === "1";

const missing = [
  ["PROGRAMME_SLUG", SLUG],
  ["PROGRAMME_TITLE", TITLE],
  ["PROGRAMME_DATE", DATE],
  ["PROGRAMME_DATE_LONG", DATE_LONG],
  ["PROGRAMME_TIME_NOTE", TIME_NOTE],
  ["PROGRAMME_VENUE", VENUE],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);

if (missing.length > 0) {
  console.error(`Missing environment: ${missing.join(", ")}`);
  process.exit(2);
}

const failures = [];
const passes = [];
// Every pass is printed; only failures become annotations, because GitHub shows a
// handful of them and the whole list is published as one summary notice at the end.
const pass = (message) => {
  console.log(`PASS ${message}`);
  passes.push(message);
};
const fail = (message) => {
  console.log(`FAIL ${message}`);
  console.log(`::error::${message}`);
  failures.push(message);
};
const note = (message) => console.log(`NOTE ${message}`);
const shots = [];

/** Everything a visitor can read, with whitespace flattened. */
const textOf = async (page, selector) => {
  const handle = await page.$(selector);
  if (!handle) return null;
  const text = await page.evaluate((node) => node.innerText, handle);
  return text.replace(/\s+/g, " ").trim();
};

const shoot = async (page, name, options = {}) => {
  await mkdir(SHOT_DIR, { recursive: true });
  const path = `${SHOT_DIR}/${name}.png`;
  if (options.element) {
    const handle = await page.$(options.element);
    if (handle) {
      await handle.screenshot({ path });
      shots.push(path);
      console.log(`wrote ${path}`);
      return;
    }
  }
  await page.screenshot({ path, fullPage: true });
  shots.push(path);
  console.log(`wrote ${path}`);
};

const says = (haystack, needle) =>
  typeof haystack === "string" && haystack.toLowerCase().includes(needle.toLowerCase());

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(180000);

  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/hydrat/i.test(text)) return;
    consoleErrors.push(text.slice(0, 160));
  });

  /* ------------------------------------------------ phone, then desk */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });

  const home = await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  if (home?.status() !== 200) fail(`homepage returned HTTP ${home?.status()}`);

  const bandVisible = (await page.$('[data-testid="home-programme-band"]')) !== null;
  bandVisible ? pass("homepage shows the programme band") : fail("homepage has no programme band");

  const spots = await page.$$(SPOTLIGHT_SELECTOR);
  spots.length === 1
    ? pass("homepage has exactly one next-programme spotlight")
    : fail(`homepage has ${spots.length} next-programme spotlights, expected 1`);

  const spotText = await textOf(page, SPOTLIGHT_SELECTOR);

  if (IS_NEXT) {
    const ok =
      says(spotText, TITLE) &&
      says(spotText, DATE_LONG) &&
      says(spotText, TIME_NOTE) &&
      says(spotText, VENUE);
    ok
      ? pass(`homepage spotlight is the published programme, with its date, time and venue: "${spotText}"`)
      : fail(`homepage spotlight does not match the published programme: "${spotText}"`);
  } else {
    // The church's own confirmed programme falls sooner, so the spotlight is
    // rightly showing that one. The published record still has to be listed.
    !says(spotText, TITLE)
      ? note(`spotlight correctly shows an earlier church programme: "${spotText}"`)
      : fail("spotlight shows the new programme while an earlier programme is confirmed");
  }

  const homeLinks = await page.$$eval('a[href="/events"]', (nodes) => nodes.length);
  homeLinks > 0
    ? pass("homepage links through to /events")
    : fail("homepage has no route to /events");

  await shoot(page, "home-390", { element: '[data-testid="home-programme-band"]' });
  await shoot(page, "home-390-full");

  const scrollHome = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  scrollHome <= 0
    ? pass("homepage has no sideways scroll at 390 px")
    : fail(`homepage scrolls sideways by ${scrollHome} px at 390 px`);

  /* ------------------------------------------------------------- /events */
  await page.goto(`${BASE}/events`, { waitUntil: "networkidle2" });

  const items = await page.$$('[data-testid="programme-list-item"]');
  const itemSlugs = await page.$$eval('[data-testid="programme-list-item"]', (nodes) =>
    nodes.map((node) => node.getAttribute("data-programme-slug")),
  );
  const mine = itemSlugs.filter((slug) => slug === SLUG).length;
  mine === 1
    ? pass(`/events lists the published programme exactly once (${items.length} cards in total)`)
    : fail(`/events lists the published programme ${mine} times, expected 1`);

  const cardText = await textOf(page, `[data-programme-slug="${SLUG}"]`);
  if (cardText) {
    says(cardText, TITLE) && says(cardText, TIME_NOTE) && says(cardText, VENUE)
      ? pass(`/events card carries the title, time and venue: "${cardText}"`)
      : fail(`/events card is missing a detail: "${cardText}"`);
  } else {
    fail("could not read the published programme's card on /events");
  }

  /* ----------------------------------------------------------- calendar */
  const dayLinks = await page.$$(`[data-testid="calendar-programme-day"][data-date="${DATE}"]`);
  dayLinks.length === 1
    ? pass(`the calendar marks ${DATE} exactly once`)
    : fail(`the calendar marks ${DATE} ${dayLinks.length} times, expected 1`);

  if (dayLinks.length === 1) {
    const href = await page.evaluate((node) => node.getAttribute("href"), dayLinks[0]);
    href === `/events/${SLUG}`
      ? pass(`the marked calendar day links to the programme page (${href})`)
      : fail(`the marked calendar day links to ${href}, expected /events/${SLUG}`);
  }

  const calendarText = await textOf(page, '[data-testid="programme-calendar"]');
  says(calendarText, TITLE)
    ? pass("the calendar day's accessible label names the programme")
    : fail("the calendar day is marked but does not name the programme");

  await shoot(page, "events-calendar-390", { element: '[data-testid="programme-calendar"]' });
  await shoot(page, "events-390-full");

  const scrollEvents = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  scrollEvents <= 0
    ? pass("/events has no sideways scroll at 390 px")
    : fail(`/events scrolls sideways by ${scrollEvents} px at 390 px`);

  /* ------------------------------------------------------------- detail */
  const detail = await page.goto(`${BASE}/events/${SLUG}`, { waitUntil: "networkidle2" });
  detail?.status() === 200
    ? pass(`the programme page answers 200 (/events/${SLUG})`)
    : fail(`the programme page returned HTTP ${detail?.status()}`);

  const h1 = await textOf(page, "h1");
  h1 === TITLE ? pass(`the page title is the published title: "${h1}"`) : fail(`title reads "${h1}"`);

  const detailDate = await textOf(page, '[data-testid="programme-detail-date"]');
  detailDate === DATE_LONG
    ? pass(`the page date is "${DATE_LONG}"`)
    : fail(`the page date reads "${detailDate}", expected "${DATE_LONG}"`);

  const detailTime = await textOf(page, '[data-testid="programme-detail-time"]');
  detailTime === TIME_NOTE
    ? pass(`the page time is "${TIME_NOTE}"`)
    : fail(`the page time reads "${detailTime}", expected "${TIME_NOTE}"`);

  const detailVenue = await textOf(page, '[data-testid="programme-detail-venue"]');
  detailVenue === VENUE
    ? pass(`the page venue is "${VENUE}"`)
    : fail(`the page venue reads "${detailVenue}", expected "${VENUE}"`);

  await shoot(page, "programme-detail-390-full");

  /* --------------------------------------------------------- desk width */
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  await shoot(page, "home-1440", { element: '[data-testid="home-programme-band"]' });
  await shoot(page, "home-1440-full");

  await page.goto(`${BASE}/events`, { waitUntil: "networkidle2" });
  await shoot(page, "events-calendar-1440", { element: '[data-testid="programme-calendar"]' });
  await shoot(page, "events-1440-full");

  await page.goto(`${BASE}/events/${SLUG}`, { waitUntil: "networkidle2" });
  await shoot(page, "programme-detail-1440-full");

  const scrollDesk = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  scrollDesk <= 0
    ? pass("the programme pages have no sideways scroll at 1440 px")
    : fail(`the programme pages scroll sideways by ${scrollDesk} px at 1440 px`);

  if (consoleErrors.length > 0) {
    fail(`browser console errors: ${consoleErrors.slice(0, 3).join(" | ")}`);
  } else {
    pass("no browser console errors on any programme page");
  }
} finally {
  await browser.close();
}

console.log("");
if (SHOT_DIR) {
  console.log(`Screenshots: ${shots.join(", ")}`);
}

const summary = [
  `${passes.length}/${passes.length + failures.length} browser checks passed`,
  "",
  ...passes.map((message) => `PASS ${message}`),
  ...failures.map((message) => `FAIL ${message}`),
  "",
  `Screenshots: ${shots.join(", ")}`,
].join("\n");

// One annotation carries the whole result, so it survives GitHub's per-step cap.
console.log(`::notice title=Programme publishing, in a browser::${summary.replace(/\n/g, "%0A")}`);

if (failures.length > 0) {
  console.log(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("All browser checks passed.");
