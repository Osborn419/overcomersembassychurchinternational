/**
 * Screenshots of the visitor register and one visitor's card, in a real browser.
 *
 * Why this exists: "works on a phone" cannot be signed off from a unit test that
 * reads class names. This job signs in as a seeded administrator, opens the
 * register and a guest's card against the real application, asserts the fixtures
 * are on screen, that nothing scrolls sideways at 390 px, and keeps the captures.
 *
 * The guests are synthetic rows written by `scripts/seed-visitor-fixtures.ts`
 * before the server starts. No production database, no real visitor, no
 * credential beyond a disposable fixture account.
 *
 * Environment: BASE, ADMIN_EMAIL, ADMIN_PASSWORD, SHOT_DIR.
 */
import { mkdir } from "node:fs/promises";
import { writeSync } from "node:fs";
import puppeteer from "puppeteer";

const BASE = process.env.BASE || "http://127.0.0.1:3000";
const SHOT_DIR = process.env.SHOT_DIR || "artifacts/visitors";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";

const failures = [];
const pass = (message) => console.log(`PASS ${message}`);
const fail = (message) => {
  console.log(`FAIL ${message}`);
  writeSync(1, `::error::${String(message).replace(/\s+/g, " ").slice(0, 900)}\n`);
  failures.push(message);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function shoot(page, name) {
  await mkdir(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
  console.log(`wrote ${SHOT_DIR}/${name}.png`);
}

const phone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const desk = { width: 1280, height: 900, deviceScaleFactor: 1 };

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });

try {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(120_000);

  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(String(error?.message || error)));

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    fail("ADMIN_EMAIL / ADMIN_PASSWORD were not provided, so the register cannot be captured");
  } else {
    /* ------------------------------------------------------------- sign in */
    await page.setViewport(phone);
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle2" });
    await page.type("#field-email", ADMIN_EMAIL);
    await page.type("#field-password", ADMIN_PASSWORD);
    await Promise.all([
      page.click('button[type="submit"]'),
      page.waitForNavigation({ waitUntil: "networkidle2", timeout: 60_000 }).catch(() => undefined),
    ]);
    await sleep(1000);

    /* ------------------------------------------------------------- register */
    const register = await page.goto(`${BASE}/admin/visitors`, { waitUntil: "networkidle2" });
    if (!register || register.status() !== 200) {
      fail(`the register answered ${register ? register.status() : "nothing"} — sign-in may have failed`);
    } else {
      const text = await page.evaluate(() => document.body.innerText);

      if (text.includes("Ama Mensah (synthetic)")) pass("the seeded returning visitor is on the register");
      else fail("the seeded returning visitor is not on the register");

      if (/Returning · 3 visits/.test(text)) pass("the returning visitor's visit count is shown");
      else fail("the returning visitor's visit count is missing");

      if (/First-time/i.test(text)) pass("first-time visitors are distinguished");
      else fail("first-time visitors are not distinguished");

      if (/overdue/i.test(text)) pass("the overdue follow-up is flagged on the register");
      else fail("the overdue follow-up is not flagged");

      if (/No follow-up consent/i.test(text)) pass("a guest without consent is marked as such");
      else fail("a guest without consent is not marked");

      if (/NaN|undefined/.test(text)) fail("the register shows NaN or undefined");
      else pass("the register shows no NaN or undefined");

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      if (sideways) fail("the register scrolls sideways at 390 px");
      else pass("the register fits 390 px without sideways scrolling");

      await shoot(page, "01-register-390");
      await page.setViewport(desk);
      await page.reload({ waitUntil: "networkidle2" });
      await shoot(page, "02-register-desktop");

      /* ----------------------------------------------------------- one card */
      const href = await page.evaluate(() => {
        const links = [...document.querySelectorAll('a[href^="/admin/visitors/"]')];
        const match = links.find((link) => (link.textContent || "").includes("Ama Mensah"));
        return (match ?? links[0])?.getAttribute("href") ?? null;
      });
      if (!href) {
        fail("no visitor card could be opened from the register");
      } else {
        await page.goto(`${BASE}${href}`, { waitUntil: "networkidle2" });
        const cardText = await page.evaluate(() => document.body.innerText);
        for (const section of ["Visit history", "Follow-ups", "Schedule a follow-up", "Relationship and private note"]) {
          if (cardText.includes(section)) pass(`the card shows "${section}"`);
          else fail(`the card does not show "${section}"`);
        }
        if (/overdue/i.test(cardText)) pass("the card flags the overdue follow-up");
        else fail("the card does not flag the overdue follow-up");

        await page.setViewport(phone);
        await page.reload({ waitUntil: "networkidle2" });
        const cardSideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        if (cardSideways) fail("the visitor card scrolls sideways at 390 px");
        else pass("the visitor card fits 390 px without sideways scrolling");
        await shoot(page, "03-card-390");

        await page.setViewport(desk);
        await page.reload({ waitUntil: "networkidle2" });
        await shoot(page, "04-card-desktop");
      }
    }
  }

  if (pageErrors.length > 0) fail(`the browser reported ${pageErrors.length} script error(s): ${pageErrors[0]}`);
  else pass("no page errors");
} finally {
  await browser.close();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s).`);
  process.exit(1);
}
console.log("\nVisitor screenshots captured.");
