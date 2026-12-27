/**
 * A real browser, a real phone width, and the two things a thumb cares about.
 *
 * The site is read on a phone far more than on a desk. This check holds the two
 * decisions made after the December review to their promise:
 *
 *   1. the assistant launcher is a small corner control on a phone — not a pill
 *      lying across a line of text — and it steps aside while the page moves;
 *   2. every footer link is a full 44 px row on a phone, while the desktop footer
 *      keeps its compact rhythm.
 *
 * It also fails on a horizontal scrollbar or a broken photograph, which are the
 * two layout faults a reader notices first.
 *
 * Run against a server that is already listening:
 *     BASE=http://127.0.0.1:3000 node scripts/check-mobile-layout.mjs
 * Needs `puppeteer` (CI installs it with --no-save; it is not a runtime dependency).
 */
import { mkdir } from "node:fs/promises";
import puppeteer from "puppeteer";
import { BAND_SELECTOR, SPOTLIGHT_SELECTOR } from "./programme-selectors.mjs";

const BASE = process.env.BASE || "http://127.0.0.1:3000";
const SHOT_DIR = process.env.SHOT_DIR || "";
const PAGES = ["/", "/about", "/events", "/giving", "/contact", "/services", "/help"];
const PUBLIC_ASSISTANT_ENABLED = process.env.OECI_PUBLIC_ASSISTANT_ENABLED?.trim() === "1";
const failures = [];

const pass = (message) => {
  console.log(`PASS ${message}`);
  console.log(`::notice::PASS ${message}`);
};
const fail = (message) => {
  console.log(`FAIL ${message}`);
  console.log(`::error::${message}`);
  failures.push(message);
};

// A picture of the two things this check is about, for a human to look at.
const shoot = async (page, name, element) => {
  if (!SHOT_DIR) return;
  await mkdir(SHOT_DIR, { recursive: true });
  const target = element ? await page.$(element) : page;
  await target.screenshot({ path: `${SHOT_DIR}/${name}.png` });
  console.log(`::notice::wrote ${SHOT_DIR}/${name}.png`);
};

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(120000);
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Development-only hydration chatter is not a layout fault.
    if (/hydrat/i.test(text)) return;
    consoleErrors.push(text.slice(0, 160));
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(`pageerror: ${String(error?.message ?? error).slice(0, 160)}`);
  });

  /* ------------------------------------------------------------ phone width */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  /*
   * Warm-up pass. `next dev` compiles each route on its first hit, and that
   * cold compile is noisy (and slow) on a small CI runner: the server log
   * fills with ArrayBuffer-transfer and ReadableStream complaints from the
   * dev toolchain itself while the page still answers 200. Visiting every
   * page once first separates "the dev server was still compiling" from a
   * real fault. Warm-up statuses are printed, never hidden — and the
   * assertion pass below still fails on any non-200, so a genuine 500 in
   * steady state is never papered over.
   */
  for (const path of PAGES) {
    try {
      const warmed = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" });
      console.log(`::notice::warm-up ${path} → ${warmed ? warmed.status() : "no response"}`);
    } catch (error) {
      console.log(`::notice::warm-up ${path} → error: ${String(error?.message ?? error).slice(0, 120)}`);
    }
  }

  for (const path of PAGES) {
    let response;
    try {
      response = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" });
    } catch (error) {
      fail(`${path} did not load at 390 px: ${String(error?.message ?? error).slice(0, 120)}`);
      continue;
    }
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      brokenImages: [...document.images].filter((image) => image.currentSrc && image.naturalWidth === 0).length,
    }));
    if (!response || response.status() !== 200) {
      fail(`${path} answered ${response ? response.status() : "nothing"} at 390 px`);
      continue;
    }
    if (metrics.overflow) fail(`${path} scrolls sideways at 390 px`);
    if (metrics.brokenImages > 0) fail(`${path} shows ${metrics.brokenImages} broken image(s) at 390 px`);
    if (!metrics.overflow && metrics.brokenImages === 0) pass(`${path} fits 390 px with every image loaded`);
  }

  /* ------------------------------------------------- programme experience */
  // The programme band and the calendar are the visible half of the publishing
  // pipeline: if the church publishes a programme and it does not fit a phone,
  // the visitor never sees it. Photographs of both are kept as artifacts.
  //
  // The spotlight is the featured card at the top of the band; its test id lives in
  // `scripts/programme-selectors.mjs` so it cannot drift away from the component
  // again (it did once, and this check failed on a page that was perfectly fine).
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  // The countdown hydrates on the client; give the card a moment to appear in
  // its final shape instead of reading a half-rendered band.
  await page.waitForSelector(SPOTLIGHT_SELECTOR, { timeout: 30000 }).catch(() => {});
  const band = await page.evaluate(
    ({ bandSelector, spotlightSelector }) => {
      const section = document.querySelector(bandSelector);
      if (!section) return null;
      const spotlight = section.querySelector(spotlightSelector);
      const heading = section.querySelector("h2");
      const titleEl = spotlight?.querySelector("h3") ?? null;
      const countdownEl = spotlight?.querySelector('[data-testid="programme-countdown"]') ?? null;
      const rect = countdownEl?.getBoundingClientRect();
      return {
        spotlight: Boolean(spotlight),
        text: (spotlight?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 800),
        slug: spotlight?.getAttribute("data-programme-slug") || "",
        eyebrow: (spotlight?.querySelector("p.eyebrow")?.textContent || "").replace(/\s+/g, " ").trim(),
        title: (titleEl?.textContent || "").replace(/\s+/g, " ").trim(),
        titleFontSize: titleEl ? parseFloat(getComputedStyle(titleEl).fontSize) : 0,
        heading: (heading?.textContent || "").trim(),
        countdown: countdownEl
          ? {
              present: true,
              state: countdownEl.getAttribute("data-countdown-state") || "",
              visible: Boolean(rect && rect.width > 0 && rect.height > 0),
              label:
                countdownEl.querySelector('[role="timer"]')?.getAttribute("aria-label") ||
                countdownEl.querySelector("p[aria-label]")?.getAttribute("aria-label") ||
                "",
              liveRegion: Boolean(countdownEl.querySelector('[role="status"]')),
            }
          : { present: false, state: "", visible: false, label: "", liveRegion: false },
        overflow: section.scrollWidth > section.clientWidth + 1,
        height: Math.round(section.getBoundingClientRect().height),
      };
    },
    { bandSelector: BAND_SELECTOR, spotlightSelector: SPOTLIGHT_SELECTOR },
  );
  if (!band) {
    fail("the homepage programme band is missing at 390 px");
  } else if (!band.spotlight) {
    fail("the homepage band has no featured programme card");
  } else {
    const failsBefore = failures.length;
    if (!band.slug) fail("the featured card does not say which programme it is showing");
    // The eyebrow is honest about which slot this is: the administrator's
    // featured programme, or simply the next one when nothing is featured.
    if (!/^(Featured programme|Next at the Embassy)$/i.test(band.eyebrow)) {
      fail(`the featured card's label is "${band.eyebrow}", not "Featured programme" or "Next at the Embassy"`);
    }
    if (!band.title) fail("the featured card shows no programme title at 390 px");
    if (band.titleFontSize > 0 && band.titleFontSize < 20) {
      fail(`the featured title is only ${band.titleFontSize}px at 390 px — too small to read comfortably`);
    }
    if (!/\b(19|20)\d\d\b/.test(band.text)) fail(`the spotlight carries no date: "${band.text.slice(0, 120)}"`);
    if (band.slug === "31st-night-service-2026-12-31") {
      if (!/31st Night/i.test(band.title)) {
        fail(`the card in the 31st Night slot is titled "${band.title}" instead of the 31st Night Service`);
      }
      if (!/31 December 2026/.test(band.text)) {
        fail(`the 31st Night's date is not displayed on its card: "${band.text.slice(0, 160)}"`);
      }
    }
    const countdown = band.countdown;
    if (!countdown.present) {
      fail("the featured card has no countdown at 390 px");
    } else {
      if (!countdown.visible) fail("the countdown is in the card but not visible at 390 px");
      if (!["upcoming", "live", "completed"].includes(countdown.state)) {
        fail(`the countdown reports an unknown state ("${countdown.state}")`);
      }
      if (!countdown.label) {
        fail("the countdown has no accessible name at 390 px");
      } else if (band.title && !countdown.label.includes(band.title)) {
        fail(`the countdown's accessible name does not name the programme: "${countdown.label}"`);
      }
      if (!countdown.liveRegion) fail("the countdown is missing its screen-reader live region");
    }
    if (failures.length === failsBefore) {
      pass(
        `the homepage featured programme is readable at 390 px: "${band.title}" — ${band.eyebrow}, ` +
          `countdown "${countdown.label.slice(0, 60)}…" (${countdown.state})`,
      );
    }
    if (band.overflow) fail("the homepage programme band scrolls sideways at 390 px");
    await shoot(page, "home-programme-band", BAND_SELECTOR);
  }

  await page.goto(`${BASE}/events`, { waitUntil: "networkidle2" });
  const calendar = await page.evaluate(() => {
    const calendar = document.querySelector('[data-testid="programme-calendar"]');
    if (!calendar) return null;
    return {
      months: calendar.querySelectorAll("div > p").length,
      marked: calendar.querySelectorAll('[data-testid="calendar-programme-day"]').length,
      overflow: calendar.scrollWidth > calendar.clientWidth + 1,
    };
  });
  if (!calendar) {
    fail("the events calendar is missing at 390 px");
  } else {
    if (calendar.marked === 0) fail("the events calendar shows no marked programme days");
    else pass(`the events calendar marks ${calendar.marked} programme day(s) at 390 px`);
    if (calendar.overflow) fail("the events calendar scrolls sideways at 390 px");
    await shoot(page, "events-calendar", '[data-testid="programme-calendar"]');
  }

  /* --------------------------------------------------------- footer targets */
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  const footer = await page.evaluate(() => {
    // Links set inside a sentence are exempt: a 44 px row would break the line.
    const links = [...document.querySelectorAll("footer a")].filter((link) => !link.closest("p"));
    const measured = links.map((link) => ({
      label: (link.getAttribute("aria-label") || link.textContent || "").trim().slice(0, 40),
      height: Math.round(link.getBoundingClientRect().height),
    }));
    const shortest = measured.reduce((worst, link) => (link.height < worst.height ? link : worst), measured[0]);
    return { count: measured.length, shortest: shortest ?? null };
  });
  if (footer.count === 0) {
    fail("no footer links found — the footer changed shape and this check is blind");
  } else if (!footer.shortest || footer.shortest.height < 44) {
    fail(
      `footer link "${footer.shortest?.label}" is ${footer.shortest?.height} px tall at 390 px; 44 px is the target`,
    );
  } else {
    pass(`all ${footer.count} footer links are at least 44 px tall at 390 px (smallest ${footer.shortest.height} px)`);
  }

  /* ------------------------------------------------------------- launcher */
  if (PUBLIC_ASSISTANT_ENABLED) {
  const launcher = async () =>
    page.evaluate(() => {
      const paintedText = (element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let text = "";
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const range = document.createRange();
          range.selectNodeContents(node);
          if (range.getClientRects().length > 0) text += node.textContent;
        }
        return text.trim();
      };
      const button = [...document.querySelectorAll("button")].find((candidate) =>
        /Open the OECI AI Church Assistant/i.test(candidate.getAttribute("aria-label") || ""),
      );
      if (!button) return null;
      const rect = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        opacity: Number(style.opacity),
        pointerEvents: style.pointerEvents,
        // Only text that is actually painted: the full label is in the markup for
        // screen readers and hidden with `sm:inline`, which is the point.
        visibleText: paintedText(button),
      };
    });

  const atRest = await launcher();
  if (!atRest) {
    fail("the assistant launcher is missing at 390 px");
  } else {
    if (atRest.width < 44 || atRest.height < 44) {
      fail(`the launcher is ${atRest.width}×${atRest.height} px at 390 px; a thumb needs 44×44`);
    } else if (atRest.width > 56 || atRest.height > 56) {
      fail(`the launcher is ${atRest.width}×${atRest.height} px at 390 px; a phone control should stay small`);
    } else {
      pass(`the launcher is ${atRest.width}×${atRest.height} px at 390 px`);
    }
    if (atRest.visibleText !== "") {
      fail(`the launcher still shows "${atRest.visibleText}" as text at 390 px; it should be icon-only there`);
    } else {
      pass("the launcher is icon-only at 390 px and carries its label for screen readers");
    }

    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const moving = await launcher();
    if (!moving || (moving.opacity > 0.2 && moving.pointerEvents !== "none")) {
      fail("the launcher stays in front of the page while it is scrolling at 390 px");
    } else {
      pass("the launcher steps aside while the page is scrolling at 390 px");
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
    const settled = await launcher();
    if (!settled || settled.opacity < 0.8) {
      fail("the launcher did not come back after scrolling stopped");
    } else {
      pass("the launcher returns once the reading stops");
    }
  }

  } else {
    const launcherPresent = await page.evaluate(() =>
      [...document.querySelectorAll("button")].some((candidate) =>
        /Open the OECI AI Church Assistant/i.test(candidate.getAttribute("aria-label") || ""),
      ),
    );
    if (launcherPresent) {
      fail("the public assistant launcher is present although it is disabled");
    } else {
      pass("the public assistant launcher is absent while the feature is disabled");
    }
  }

  /* --------------------------------------- nothing readable under the corner */
  // The original fault was a button lying across a line of text. Whatever else
  // moves, the foot of every page must end above the corner control.
  for (const path of PAGES) {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" });
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await new Promise((resolve) => setTimeout(resolve, 1000));
    if (!PUBLIC_ASSISTANT_ENABLED) {
      const launcherPresent = await page.evaluate(() =>
        [...document.querySelectorAll("button")].some((candidate) =>
          /Open the OECI AI Church Assistant/i.test(candidate.getAttribute("aria-label") || ""),
        ),
      );
      if (launcherPresent) {
        fail(`${path} renders the assistant launcher while the assistant is disabled`);
      } else {
        pass(`${path} keeps the disabled assistant launcher absent at 390 px`);
      }
      continue;
    }
    const covered = await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find((candidate) =>
        /Open the OECI AI Church Assistant/i.test(candidate.getAttribute("aria-label") || ""),
      );
      if (!button) return ["(launcher missing)"];
      const box = button.getBoundingClientRect();
      const hits = [];
      for (const element of document.querySelectorAll("footer p, footer li, footer span, footer h3")) {
        if (button.contains(element) || element === button) continue;
        const text = (element.textContent || "").trim();
        if (!text) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const overlaps =
          rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top;
        if (overlaps) hits.push(text.slice(0, 40));
      }
      return hits;
    });
    if (covered.length) {
      fail(`${path} still has "${covered[0]}" underneath the launcher at the foot of the page`);
    } else {
      pass(`${path} ends its text above the launcher at 390 px`);
    }
  }

  /* ---------------------------------------------------- desktop unchanged */
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  const desktop = await page.evaluate((spotlightSelector) => {
    const links = [...document.querySelectorAll("footer a")].filter(
      (link) => !link.closest("p") && !link.matches("[data-whatsapp-link]"),
    );
    const heights = links.map((link) => Math.round(link.getBoundingClientRect().height));
    const whatsapp = document.querySelector("footer [data-whatsapp-link]");
    const whatsappHeight = whatsapp ? Math.round(whatsapp.getBoundingClientRect().height) : 0;
    const button = [...document.querySelectorAll("button")].find((candidate) =>
      /Open the OECI AI Church Assistant/i.test(candidate.getAttribute("aria-label") || ""),
    );
    const rect = button ? button.getBoundingClientRect() : null;
    const featured = document.querySelector(spotlightSelector);
    return {
      smallestLink: heights.length ? Math.min(...heights) : 0,
      launcherWidth: rect ? Math.round(rect.width) : 0,
      launcherText: button ? (button.textContent || "").trim() : "",
      launcherOpacity: button ? Number(getComputedStyle(button).opacity) : 0,
      whatsappHeight,
      featuredPresent: Boolean(featured),
      countdownPresent: Boolean(featured?.querySelector('[data-testid="programme-countdown"]')),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  }, SPOTLIGHT_SELECTOR);
  if (desktop.smallestLink > 30) {
    fail(`desktop footer links are ${desktop.smallestLink} px tall; the compact footer was changed`);
  } else {
    pass(`the desktop footer keeps its compact ${desktop.smallestLink} px rhythm`);
  }
  if (desktop.whatsappHeight > 40) {
    fail(`the desktop WhatsApp pill grew to ${desktop.whatsappHeight} px; it should stay at its compact height`);
  } else {
    pass(`the desktop WhatsApp pill keeps its ${desktop.whatsappHeight} px height`);
  }
  if (!desktop.featuredPresent) {
    fail("the homepage featured programme card is missing at desktop width");
  } else if (!desktop.countdownPresent) {
    fail("the featured programme has no countdown at desktop width");
  } else {
    pass("the desktop homepage shows the featured programme with its countdown");
  }
  if (desktop.overflow) {
    fail("the desktop homepage scrolls sideways at 1440 px");
  } else {
    pass("the desktop homepage fits 1440 px with no sideways scroll");
  }
  await shoot(page, "1440-home");
  await shoot(page, "1440-footer", "footer");
  if (!PUBLIC_ASSISTANT_ENABLED) {
    if (desktop.launcherWidth !== 0) {
      fail("the desktop assistant launcher is present although it is disabled");
    } else {
      pass("the desktop assistant launcher remains hidden while disabled");
    }
  } else if (desktop.launcherWidth < 140 || !/Ask the Church Assistant/.test(desktop.launcherText)) {
    fail("the desktop launcher lost its label");
  } else {
    pass("the desktop launcher keeps its label");
  }

  /* ------------------------------------------------------------- console */
  if (consoleErrors.length) {
    fail(
      `the browser reported ${consoleErrors.length} console error(s): ${consoleErrors.slice(0, 3).join(" | ")}`,
    );
  } else {
    pass("no console errors on any checked page");
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.log(`\n${failures.length} layout check(s) failed`);
  process.exit(1);
}
console.log("\nall mobile layout checks passed");
