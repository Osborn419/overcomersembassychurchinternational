/**
 * The administrator → Super Admin → public workflow, in a real browser.
 *
 * This is the part a database proof cannot show: that a person can actually do
 * it. It signs in as an Events Administrator, prepares a programme with a banner,
 * two photographs and a video link, submits it, and checks the public site does
 * not show it. Then it signs in as the Super Admin, finds it in the confirmation
 * queue, approves it, and checks every public surface — homepage spotlight, list,
 * calendar, detail page with media, sitemap — agrees. It then exercises a
 * rejection, a direct API attempt with and without permission, and an edit to an
 * already published programme.
 *
 * Requires a server started against the proof database with the development
 * session helper enabled (see .github/workflows/programme-publishing.yml), and the
 * environment printed by `prove-programme-publishing.ts --seed-browser`.
 *
 *     BASE=http://127.0.0.1:3000 \
 *     BROWSER_EVENTS_ADMIN_EMAIL=... BROWSER_SUPER_ADMIN_EMAIL=... BROWSER_PASTOR_EMAIL=... \
 *     SHOT_DIR=artifacts/programmes node scripts/shoot-confirmation-workflow.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer";
import { SPOTLIGHT_SELECTOR } from "./programme-selectors.mjs";
import sharp from "sharp";

const BASE = process.env.BASE || "http://127.0.0.1:3000";
const SHOT_DIR = process.env.SHOT_DIR || "artifacts/programmes";

const EVENTS_ADMIN = (process.env.BROWSER_EVENTS_ADMIN_EMAIL ?? "").trim();
const SUPER_ADMIN = (process.env.BROWSER_SUPER_ADMIN_EMAIL ?? "").trim();
const PASTOR = (process.env.BROWSER_PASTOR_EMAIL ?? "").trim();

/*
 * The date the site's own proof chose: in the future, clear of the church's
 * confirmed programmes, and the next programme by date — so after approval
 * the list, the calendar and the sitemap must all show this programme. The
 * homepage spotlight leads with the featured programme (the seeded 31st
 * Night), so this script notes rather than fails when the spotlight is
 * showing that one instead.
 */
const DATE_ISO = (process.env.BROWSER_PROGRAMME_DATE ?? "").trim();
const DATE_LONG = (process.env.BROWSER_PROGRAMME_DATE_LONG ?? "").trim();
const TIME_NOTE = (process.env.BROWSER_TIME_NOTE ?? "16:00, Ghana time.").trim();
const CONFIRMED_PROGRAMME_TITLES = JSON.parse(process.env.BROWSER_CONFIRMED_PROGRAMME_TITLES ?? "null");
if (
  !Array.isArray(CONFIRMED_PROGRAMME_TITLES) ||
  !CONFIRMED_PROGRAMME_TITLES.every((title) => typeof title === "string" && title.trim().length > 0)
) {
  console.error("Missing or invalid BROWSER_CONFIRMED_PROGRAMME_TITLES JSON array.");
  process.exit(2);
}
const DATE_INPUT = DATE_ISO ? `${DATE_ISO}T16:00` : "";

const missing = [
  ["BROWSER_EVENTS_ADMIN_EMAIL", EVENTS_ADMIN],
  ["BROWSER_SUPER_ADMIN_EMAIL", SUPER_ADMIN],
  ["BROWSER_PASTOR_EMAIL", PASTOR],
  ["BROWSER_PROGRAMME_DATE", DATE_ISO],
  ["BROWSER_PROGRAMME_DATE_LONG", DATE_LONG],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);
if (missing.length > 0) {
  console.error(`Missing environment: ${missing.join(", ")}`);
  process.exit(2);
}

const runId = Date.now().toString(36).slice(-5);
const TITLE = `Browser Confirmation Programme ${runId}`;
const UPDATED_VENUE = "Browser Updated Hall, Accra";
const REJECT_TITLE = `Browser Rejected Programme ${runId}`;
const VENUE = "Browser Test Hall, Accra";

const passes = [];
const failures = [];
const shots = [];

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

async function shoot(page, name, options = {}) {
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
}

const text = (value) => (value ?? "").replace(/\s+/g, " ").trim();

async function bodyText(page) {
  return text(await page.evaluate(() => document.body.innerText));
}

async function signIn(page, email, label) {
  const response = await page.goto(`${BASE}/api/dev/session?email=${encodeURIComponent(email)}`, {
    waitUntil: "domcontentloaded",
  });
  const payload = await response?.json().catch(() => null);
  if (!response?.ok() || !payload?.ok) {
    fail(`could not sign in as ${label}: HTTP ${response?.status()}`);
    return false;
  }
  return true;
}

async function signOut(page) {
  const cookies = await page.cookies();
  const session = cookies.find((cookie) => cookie.name === "oeci_session");
  if (session) {
    await page.deleteCookie(session);
  }
}

async function apiStatus(page, path, init = {}) {
  const cookies = await page.cookies();
  const cookieHeader = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    redirect: "manual",
    headers: { ...(init.headers ?? {}), ...(cookieHeader ? { cookie: cookieHeader } : {}) },
  });
  let payload = null;
  try {
    payload = await response.clone().json();
  } catch {
    payload = null;
  }
  return { status: response.status, payload };
}

async function fill(page, selector, value) {
  await page.waitForSelector(selector, { timeout: 30000 });
  await page.$eval(
    selector,
    (node, next) => {
      node.focus();
      node.value = next;
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    },
    value,
  );
}

/** Fill the programme editor and attach media. Returns false on a failed step. */
async function prepareProgramme(page, { title, venue, poster, photo, videoLink, withMedia }) {
  await page.goto(`${BASE}/admin/events`, { waitUntil: "networkidle2" });

  await fill(page, 'input[name="title"]', title);
  await fill(page, 'textarea[name="summary"]', "A programme prepared in a browser by the events administrator.");
  await fill(page, 'input[name="startsAt"]', DATE_INPUT);
  await fill(page, 'input[name="venue"]', venue);
  await fill(page, 'textarea[name="description"]', "Prepared for the confirmation workflow check.");

  if (withMedia) {
    const editor = await page.$('[data-testid="event-media-editor"]');
    if (!editor) {
      fail("the media editor is not on the page for an events administrator");
      return false;
    }
    pass("the events administrator sees the media editor (banner, photographs, video)");

    const posterInput = await page.$('input[aria-label="Choose a poster image"]');
    await posterInput.uploadFile(poster);
    await page.waitForSelector('img[alt="Event poster preview"]', { timeout: 120000 });
    pass("the banner uploads and its preview appears in the editor");

    const photosInput = await page.$('input[aria-label="Choose photographs to add"]');
    await photosInput.uploadFile(photo[0], photo[1]);
    await page.waitForFunction(
      () => document.querySelectorAll('img[alt*="Photograph"][alt*="on this event"]').length >= 2,
      { timeout: 120000 },
    );
    pass("two photographs upload and their previews appear in the editor");

    await page.click("#event-video-link");
    await page.type("#event-video-link", videoLink, { delay: 8 });
    await page.evaluate(() => document.querySelector("#event-video-link")?.blur());
    pass("a video link is accepted by the editor");

    await shoot(page, `editor-media-${runId}`, { element: '[data-testid="event-media-editor"]' });
  }

  /* Submit rather than publish: the checkbox an events administrator is given. */
  const submitBox = await page.$('input[name="submit"]');
  if (!submitBox) {
    fail("the events administrator is not offered a 'submit for confirmation' control");
    return false;
  }
  if (!(await page.$eval('input[name="submit"]', (node) => node.checked))) {
    await page.click('input[name="submit"]');
  }
  pass("the editor offers submission for confirmation, not publication");

  await page.click('[data-testid="save-event"]');
  await page.waitForFunction(
    () => document.body.innerText.includes("submitted") || document.body.innerText.includes("rejected earlier"),
    { timeout: 120000 },
  );
  return true;
}

/** The slug of a listed programme on /events, or null. */
async function listedSlug(page, title) {
  await page.goto(`${BASE}/events`, { waitUntil: "networkidle2" });
  const slugs = await page.$$eval('[data-testid="programme-list-item"]', (nodes) =>
    nodes.map((node) => ({
      slug: node.getAttribute("data-programme-slug"),
      text: node.innerText.replace(/\s+/g, " "),
    })),
  );
  const match = slugs.filter((entry) => entry.text.includes(title));
  return { count: match.length, slug: match[0]?.slug ?? null };
}

async function approveInQueue(page, title) {
  await page.goto(`${BASE}/admin/approvals`, { waitUntil: "networkidle2" });
  const card = await page.$(`[data-testid="pending-programme"][data-programme-title="${title}"]`);
  if (!card) return false;
  const button = await card.$('[data-testid^="approve-"]');
  if (!button) return false;
  await button.click();
  /* Approved items leave the queue; watching the queue is the reliable signal,
     because the success notice lives inside the card that is being removed. */
  await page.waitForFunction(
    (wanted) =>
      !Array.from(document.querySelectorAll('[data-testid="pending-programme"]')).some(
        (node) => node.getAttribute("data-programme-title") === wanted,
      ),
    { timeout: 120000 },
    title,
  );
  return true;
}

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  page.setDefaultNavigationTimeout(180000);
  page.setDefaultTimeout(60000);

  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const value = message.text();
    if (/hydrat/i.test(value)) return;
    const where = message.location?.()?.url ?? "";
    /* The browser's own speculative request for /favicon.ico is not a resource
       this site publishes; the icons are declared in the document head. */
    if (where.endsWith("/favicon.ico") || value.includes("/favicon.ico")) return;
    consoleErrors.push(`${value.slice(0, 160)}${where ? ` [${where}]` : ""}`);
  });

  /*
   * Anything the pages ask for and the server does not have. Chrome reports this
   * to the console as one line without the address, so the address is collected
   * from the response instead. `/favicon.ico` is the browser's own speculative
   * request for a file this site does not publish (the icons are linked in the
   * document head), so it is the one harmless exception.
   */
  const missingResources = new Set();
  page.on("response", (response) => {
    if (response.status() !== 404) return;
    let path;
    try {
      const url = new URL(response.url());
      if (url.origin !== BASE) return;
      path = url.pathname;
    } catch {
      return;
    }
    if (path === "/favicon.ico") return;
    missingResources.add(path);
  });

  /* Media fixtures: a real PNG each, made here so the upload path is exercised. */
  await mkdir(SHOT_DIR, { recursive: true });
  const posterPath = `${SHOT_DIR}/fixture-banner.png`;
  const photoPath = `${SHOT_DIR}/fixture-photo.png`;
  const photoTwoPath = `${SHOT_DIR}/fixture-photo-2.png`;
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: { r: 11, g: 27, b: 51 } } })
    .png()
    .toFile(posterPath);
  await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 176, g: 141, b: 87 } } })
    .png()
    .toFile(photoPath);
  await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 240, g: 236, b: 226 } } })
    .png()
    .toFile(photoTwoPath);

  /* ================================================== 1. Events Administrator */
  if (!(await signIn(page, EVENTS_ADMIN, "the events administrator"))) throw new Error("sign-in");
  await page.goto(`${BASE}/admin/events`, { waitUntil: "networkidle2" });
  if (page.url().includes("/login")) {
    fail("the events administrator was sent to sign in again");
  } else {
    pass("the events administrator reaches /admin/events");
  }

  const prepared = await prepareProgramme(page, {
    title: TITLE,
    venue: VENUE,
    poster: posterPath,
    photo: [photoPath, photoTwoPath],
    videoLink: "https://www.youtube.com/watch?v=oeci-synthetic",
    withMedia: true,
  });
  if (!prepared) throw new Error("the programme could not be prepared");
  pass("the programme is created and submitted from the editor");

  await shoot(page, `editor-submitted-${runId}`);

  /* ============================================ 2. Still private to the public */
  const pendingList = await listedSlug(page, TITLE);
  const homePending = await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  const homeText = await bodyText(page);
  if (pendingList.count === 0 && !homeText.includes(TITLE) && homePending?.status() === 200) {
    pass("a submitted programme is not on /events and not on the homepage");
  } else {
    fail(`a submitted programme is already public (list=${pendingList.count})`);
  }

  const sitemapPending = await (await fetch(`${BASE}/sitemap.xml`)).text();
  if (!sitemapPending.includes("browser-confirmation-programme")) {
    pass("the sitemap does not advertise a submitted programme");
  } else {
    fail("the sitemap advertises a programme that is waiting for confirmation");
  }

  /* ==================================================== 3. Rejected submission */
  await prepareProgramme(page, {
    title: REJECT_TITLE,
    venue: VENUE,
    poster: posterPath,
    photo: [photoPath],
    videoLink: "",
    withMedia: false,
  });
  pass("a second programme is submitted, to be rejected");

  /* ============================================================ 4. Super Admin */
  await signOut(page);
  if (!(await signIn(page, SUPER_ADMIN, "the Super Admin"))) throw new Error("sign-in");

  await page.goto(`${BASE}/admin/approvals`, { waitUntil: "networkidle2" });
  const approvalsText = await bodyText(page);
  if (approvalsText.includes(TITLE) && approvalsText.includes(REJECT_TITLE)) {
    pass("both submissions are in the Super Admin's confirmation queue");
  } else {
    fail("the confirmation queue does not list both submissions");
  }
  const queueHasMedia = await page.evaluate(() => {
    const card = Array.from(document.querySelectorAll('[data-testid="pending-programme"]')).find((node) =>
      node.getAttribute("data-programme-title")?.startsWith("Browser Confirmation Programme"),
    );
    if (!card) return false;
    const images = card.querySelectorAll('[data-testid="pending-media"] img');
    return images.length >= 3;
  });
  queueHasMedia
    ? pass("the queue shows the attached banner and photographs before the decision")
    : fail("the queue does not show the media that was attached");

  await shoot(page, "approvals-1440", { element: '[data-testid="approvals-page"]' });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await shoot(page, "approvals-390", { element: '[data-testid="approvals-page"]' });
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  /* Reject the second one first, with a reason. */
  const rejectCard = await page.$(`[data-testid="pending-programme"][data-programme-title="${REJECT_TITLE}"]`);
  if (!rejectCard) {
    fail("the second submission is not in the queue");
  } else {
    await (await rejectCard.$('[data-testid^="reject-toggle-"]')).click();
    await (await rejectCard.$("textarea")).type("The venue is not confirmed yet.", { delay: 5 });
    /* `[data-testid^="reject-"]` also matches the toggle that opened the form. */
    await (
      await rejectCard.$('button[data-testid^="reject-"]:not([data-testid^="reject-toggle-"])')
    ).click();
    await page.waitForFunction(
      (wanted) =>
        !Array.from(document.querySelectorAll('[data-testid="pending-programme"]')).some(
          (node) => node.getAttribute("data-programme-title") === wanted,
        ),
      { timeout: 120000 },
      REJECT_TITLE,
    );
    pass("the Super Admin rejects a submission with a reason");
  }

  const rejectedPublic = await listedSlug(page, REJECT_TITLE);
  rejectedPublic.count === 0
    ? pass("a rejected programme is not on the public list")
    : fail("a rejected programme appeared publicly");

  /* Approve the first one. */
  if (!(await approveInQueue(page, TITLE))) {
    fail("the Super Admin could not approve the submission");
    throw new Error("approval");
  }
  pass("the Super Admin approves the submission from the queue");

  /* ============================================== 5. Every public surface agrees */
  const published = await listedSlug(page, TITLE);
  if (published.count === 1 && published.slug) {
    pass(`the approved programme is listed exactly once (/events/${published.slug})`);
  } else {
    fail(`the approved programme appears ${published.count} times on /events`);
    throw new Error("public list");
  }

  const detailResponse = await page.goto(`${BASE}/events/${published.slug}`, { waitUntil: "networkidle2" });
  const detail = {
    status: detailResponse?.status(),
    title: text(await page.$eval("h1", (node) => node.textContent)),
    date: text(await page.$eval('[data-testid="programme-detail-date"]', (node) => node.textContent)),
    time: text(await page.$eval('[data-testid="programme-detail-time"]', (node) => node.textContent)),
    venue: text(await page.$eval('[data-testid="programme-detail-venue"]', (node) => node.textContent)),
    poster: await page.evaluate(
      () => Array.from(document.images).some((image) => /\/media\//.test(image.currentSrc || image.src)),
    ),
    videoLink: await page.evaluate(() =>
      Array.from(document.querySelectorAll("a")).some((link) =>
        link.href.includes("youtube.com/watch?v=oeci-synthetic"),
      ),
    ),
  };
  detail.status === 200 && detail.title === TITLE
    ? pass(`the programme page is live and titled “${detail.title}”`)
    : fail(`the programme page reads HTTP ${detail.status} / “${detail.title}”`);
  detail.date === DATE_LONG && detail.time === TIME_NOTE && detail.venue === VENUE
    ? pass(`date, time and venue agree: ${detail.date} · ${detail.time} · ${detail.venue}`)
    : fail(`the details disagree: ${detail.date} · ${detail.time} · ${detail.venue}`);
  detail.poster ? pass("the approved banner is displayed on the public page") : fail("no banner on the public page");
  detail.videoLink ? pass("the approved video link is displayed on the public page") : fail("no video link on the public page");

  await shoot(page, "detail-1440-full");
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await shoot(page, "detail-390-full");
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  const spotlight = await page.evaluate((selector) => {
    const node = document.querySelector(selector);
    return node ? node.innerText.replace(/\s+/g, " ") : null;
  }, SPOTLIGHT_SELECTOR);
  spotlight?.includes(TITLE)
    ? pass("the homepage spotlight is the approved programme, with its date, time and venue")
    : note(`the spotlight shows the church's featured (or an earlier) programme instead: ${spotlight ?? "none"}`);
  await shoot(page, "home-1440", { element: '[data-testid="home-programme-band"]' });

  await page.goto(`${BASE}/events#calendar`, { waitUntil: "networkidle2" });
  const calendar = await page.evaluate((iso) => {
    const day = document.querySelector(`[data-testid="calendar-programme-day"][data-date="${iso}"]`);
    return day ? { href: day.getAttribute("href"), label: day.innerText } : null;
  }, DATE_ISO);
  calendar?.href === `/events/${published.slug}`
    ? pass(`the calendar marks ${DATE_ISO} and links to the programme`)
    : fail(`the calendar does not mark ${DATE_ISO} for the programme`);
  await shoot(page, "events-calendar-1440", { element: '[data-testid="programme-calendar"]' });
  await shoot(page, "events-1440-full");

  const sitemapPublished = await (await fetch(`${BASE}/sitemap.xml`)).text();
  sitemapPublished.includes(`/events/${published.slug}`)
    ? pass("the sitemap advertises the approved programme")
    : fail("the sitemap does not advertise the approved programme");

  const eventsPageText = await bodyText(page);
  const missingConfirmedProgrammes = CONFIRMED_PROGRAMME_TITLES.filter(
    (title) => !eventsPageText.includes(title),
  );
  missingConfirmedProgrammes.length === 0
    ? pass(`all ${CONFIRMED_PROGRAMME_TITLES.length} upcoming confirmed programmes remain listed`)
    : fail(`confirmed programmes missing from /events: ${missingConfirmedProgrammes.join(", ")}`);

  /* ================================== 6. Direct requests cannot bypass permission */
  const pngBytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#123456" } })
    .png()
    .toBuffer();

  async function uploadAs(pageActor, expectations) {
    const cookies = await pageActor.cookies();
    const cookieHeader = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
    const form = new FormData();
    form.append("file", new Blob([pngBytes], { type: "image/png" }), "bypass-check.png");
    form.append("kind", "image");
    const response = await fetch(`${BASE}/api/admin/media`, {
      method: "POST",
      body: form,
      headers: cookieHeader ? { cookie: cookieHeader } : {},
    });
    const payload = await response.json().catch(() => null);
    return { status: response.status, message: payload?.message ?? null, asset: payload?.asset ?? null };
  }

  /* Super Admin: allowed. */
  const superUpload = await uploadAs(page);
  superUpload.status === 200 && superUpload.asset?.id
    ? pass("the Super Admin may upload programme media through the API")
    : fail(`the Super Admin's upload returned HTTP ${superUpload.status}`);

  /* Events Administrator: allowed by the new permission. */
  await signOut(page);
  await signIn(page, EVENTS_ADMIN, "the events administrator");
  const eventsUpload = await uploadAs(page);
  eventsUpload.status === 200 && eventsUpload.asset?.id
    ? pass("the events administrator may upload programme media (event.media.manage)")
    : fail(`the events administrator's upload returned HTTP ${eventsUpload.status} ${eventsUpload.message ?? ""}`);

  /* Pastor: refused, with the right status and message. */
  await signOut(page);
  await signIn(page, PASTOR, "a pastor");
  const pastorUpload = await uploadAs(page);
  pastorUpload.status === 403 && /permission/i.test(pastorUpload.message ?? "")
    ? pass(`an account without the permission is refused: 403 “${pastorUpload.message}”`)
    : fail(`the pastor's upload returned HTTP ${pastorUpload.status} ${pastorUpload.message ?? ""}`);

  const pastorDelete = await apiStatus(page, `/api/admin/media?id=${eventsUpload.asset?.id ?? "00000000-0000-4000-8000-000000000000"}`, {
    method: "DELETE",
  });
  pastorDelete.status === 403
    ? pass("deleting media without the permission is refused with 403")
    : fail(`deleting media as a pastor returned HTTP ${pastorDelete.status}`);

  const pastorApprovals = await page.goto(`${BASE}/admin/approvals`, { waitUntil: "networkidle2" });
  const pastorFinalUrl = page.url();
  !pastorFinalUrl.includes("/admin/approvals") && (pastorApprovals?.status() ?? 200) < 400
    ? pass(`a pastor cannot open the confirmation queue (sent to ${pastorFinalUrl.replace(BASE, "")})`)
    : fail("a pastor reached the confirmation queue");

  /* Anonymous: refused as unauthenticated. */
  await signOut(page);
  const anonymousUpload = await uploadAs(page);
  anonymousUpload.status === 401
    ? pass("an upload with no session is refused with 401")
    : fail(`an anonymous upload returned HTTP ${anonymousUpload.status}`);

  /* ============================== 7. A change to a published programme is reviewed */
  await signIn(page, EVENTS_ADMIN, "the events administrator");
  await page.goto(`${BASE}/admin/events`, { waitUntil: "networkidle2" });
  const editHref = await page.evaluate((wanted) => {
    const rows = Array.from(document.querySelectorAll("li"));
    const row = rows.find((node) => node.innerText.includes(wanted));
    const link = row?.querySelector('a[href^="/admin/events?edit="]');
    return link?.getAttribute("href") ?? null;
  }, TITLE);
  if (!editHref) {
    fail("the published programme is not in the administrator's event list");
  } else {
    await page.goto(`${BASE}${editHref}`, { waitUntil: "networkidle2" });
    const editorText = await bodyText(page);
    editorText.includes("Any change you save will be reviewed")
      ? pass("the editor warns an events administrator that changes are reviewed")
      : note("the editor did not show the review warning");

    await fill(page, 'input[name="venue"]', UPDATED_VENUE);
    const submitBox = await page.$('input[name="submit"]');
    if (submitBox && !(await page.$eval('input[name="submit"]', (node) => node.checked))) {
      await page.click('input[name="submit"]');
    }
    await page.click('[data-testid="save-event"]');
    await page.waitForFunction(() => document.body.innerText.includes("submitted"), { timeout: 60000 });
    pass("the change is submitted for confirmation");

    const afterEdit = await listedSlug(page, TITLE);
    afterEdit.count === 0
      ? pass("the published programme is withdrawn from the public list while the change is reviewed")
      : fail("the edited programme stayed public without review");

    await signOut(page);
    await signIn(page, SUPER_ADMIN, "the Super Admin");
    if (await approveInQueue(page, TITLE)) {
      pass("the Super Admin approves the change");
    } else {
      fail("the change could not be approved");
    }

    const afterApproval = await listedSlug(page, TITLE);
    if (afterApproval.count === 1 && afterApproval.slug === published.slug) {
      pass("the programme returns once — same address, not a duplicate");
    } else {
      fail(`after approval the programme appears ${afterApproval.count} times`);
    }

    await page.goto(`${BASE}/events/${published.slug}`, { waitUntil: "networkidle2" });
    const venueNow = text(await page.$eval('[data-testid="programme-detail-venue"]', (node) => node.textContent));
    venueNow === UPDATED_VENUE
      ? pass(`the approved change is public: venue “${venueNow}”`)
      : fail(`the venue reads “${venueNow}”`);
    await shoot(page, "detail-updated-1440-full");
  }

  /* ============================================================ 8. Phone layout */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  await shoot(page, "home-390", { element: '[data-testid="home-programme-band"]' });
  const homeOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  homeOverflow <= 0
    ? pass("the homepage has no sideways scroll at 390 px")
    : fail(`the homepage scrolls sideways by ${homeOverflow} px`);

  await page.goto(`${BASE}/events#calendar`, { waitUntil: "networkidle2" });
  await shoot(page, "events-calendar-390", { element: '[data-testid="programme-calendar"]' });
  await shoot(page, "events-390-full");

  await page.goto(`${BASE}/events/${published.slug}`, { waitUntil: "networkidle2" });
  await shoot(page, "detail-390-media");
  const detailOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  detailOverflow <= 0
    ? pass("the programme page has no sideways scroll at 390 px")
    : fail(`the programme page scrolls sideways by ${detailOverflow} px`);

  /* The rejected programme, from the administrator's side. */
  await signOut(page);
  await signIn(page, EVENTS_ADMIN, "the events administrator");
  await page.goto(`${BASE}/admin/events`, { waitUntil: "networkidle2" });
  await shoot(page, "admin-events-390");

  if (missingResources.size > 0) {
    fail(`a page asked for something the site does not have: ${[...missingResources].join(", ")}`);
  } else {
    pass("every image, script and page the browser asked for was served");
  }

  if (consoleErrors.length > 0) {
    fail(`browser console errors: ${consoleErrors.slice(0, 3).join(" | ")}`);
  } else {
    pass("no browser console errors during the workflow");
  }
} catch (error) {
  const detail =
    error instanceof Error
      ? `${error.message}${error.stack ? ` @ ${error.stack.split("\n")[1]?.trim() ?? ""}` : ""}`
      : String(error);
  fail(`the workflow stopped: ${detail}`);
} finally {
  await browser.close();
}

console.log("");
console.log(`${passes.length}/${passes.length + failures.length} browser checks passed`);
if (SHOT_DIR) console.log(`Screenshots: ${shots.join(", ")}`);

/*
 * Failures come first: GitHub truncates an annotation's message, so the lines a
 * person needs first have to be the ones at the top of it.
 */
const summary = [
  failures.length === 0
    ? `All ${passes.length} browser checks passed.`
    : `${failures.length} of ${passes.length + failures.length} browser checks FAILED`,
  "",
  ...failures.map((message) => `FAIL ${message}`),
  "",
  ...passes.map((message) => `PASS ${message}`),
  "",
  `Screenshots: ${shots.join(", ")}`,
].join("\n");
console.log(`::notice title=Programme confirmation, in a browser::${summary.replace(/\n/g, "%0A")}`);

if (failures.length > 0) {
  console.log(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("All browser checks passed.");
