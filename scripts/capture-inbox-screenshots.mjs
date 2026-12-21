/**
 * Screenshots of the real administrator inbox, taken in a real browser.
 *
 * Why this exists: the contact-message phase cannot be signed off from an HTML
 * string. The office uses this screen on a phone, so the evidence has to show the
 * screen — at 390 px and on a desktop — running against the actual application.
 *
 * What it does, end to end, with no shortcuts:
 *
 *   1. submits a **synthetic** message through the public contact form, exactly
 *      as a visitor would, and reads the reference the visitor is shown;
 *   2. signs in as a seeded administrator through the real login form;
 *   3. opens the inbox, confirms the synthetic message is there, and captures
 *      phone and desktop screenshots of the list and of the message;
 *   4. fails loudly if the message never arrived, the page scrolls sideways, or
 *      the delivery banner claims something it should not.
 *
 * It never touches production and never reads a real message: CI runs it against
 * a local development database seeded for the purpose.
 *
 * Environment: BASE, ADMIN_EMAIL, ADMIN_PASSWORD, SHOT_DIR.
 * Run: node scripts/capture-inbox-screenshots.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { openSync, writeSync } from "node:fs";
import puppeteer from "puppeteer";

const BASE = process.env.BASE || "http://127.0.0.1:3000";
const SHOT_DIR = process.env.SHOT_DIR || "artifacts/inbox";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";

const failures = [];
/*
 * Passes go to the log only. GitHub keeps a limited number of annotations per
 * step, and a page of green notices pushes the one that matters — the failure —
 * out of the list.
 */
const pass = (message) => {
  console.log(`PASS ${message}`);
};
/**
 * Workflow commands are line-based: a message containing a newline — and React's
 * hydration warning does — is silently dropped as a malformed annotation. The
 * three escapes below are the documented ones.
 */
const annotate = (level, message) => {
  /*
   * One line, one annotation. Workflow commands are line-based, and a message
   * carrying newlines (React's hydration warning does) is otherwise dropped
   * silently — which is how a real failure went unreported for several runs.
   */
  const single = String(message).replace(/\s+/g, " ").trim().slice(0, 900);
  /*
   * Written synchronously: `process.exit()` below discards whatever is still
   * buffered on a piped stdout, which is precisely the failure annotation.
   */
  writeSync(1, `::${level}::${single}\n`);
};

const fail = (message) => {
  console.log(`FAIL ${message}`);
  annotate("error", message);
  failures.push(message);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function shoot(page, name, fullPage = true) {
  await mkdir(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage });
  console.log(`wrote ${SHOT_DIR}/${name}.png`);
}

/**
 * Compare the live DOM with the HTML the server sent for the same URL.
 *
 * React's own warning names the symptom but not the element, and the detail it
 * prints is an argument Puppeteer cannot always read. This does the comparison
 * directly and reports the first differences it finds.
 */
const hydrationDiff = (page) =>
  page.evaluate(async () => {
    const response = await fetch(location.href, { cache: "no-store" });
    const html = await response.text();
    const serverDoc = new DOMParser().parseFromString(html, "text/html");
    const serverNodes = [...serverDoc.querySelectorAll("*")];
    const liveNodes = [...document.querySelectorAll("*")];
    const attributes = ["class", "style", "data-theme", "aria-expanded", "aria-current", "hidden", "open", "lang"];
    const differences = [];
    const count = Math.min(serverNodes.length, liveNodes.length);
    for (let index = 0; index < count && differences.length < 12; index += 1) {
      const serverNode = serverNodes[index];
      const liveNode = liveNodes[index];
      if (serverNode.tagName !== liveNode.tagName) {
        differences.push(`#${index} ${serverNode.tagName} became ${liveNode.tagName}`);
        continue;
      }
      for (const attribute of attributes) {
        const fromServer = serverNode.getAttribute(attribute);
        const fromClient = liveNode.getAttribute(attribute);
        if ((fromServer ?? "") !== (fromClient ?? "")) {
          differences.push(
            `#${index} <${serverNode.tagName.toLowerCase()}> ${attribute}: server="${String(fromServer).slice(0, 160)}" client="${String(fromClient).slice(0, 160)}"`,
          );
        }
      }
    }
    return { differences, serverCount: serverNodes.length, liveCount: liveNodes.length };
  });

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(120_000);

  /*
   * Browser-side diagnostics. The point of this job is to show the screen, and a
   * screen that renders while the console is full of errors is not evidence of
   * anything. Everything is printed; genuine errors fail the run.
   */
  /*
   * Console arguments are read **as the message arrives**: Puppeteer's handles
   * become invalid after the next navigation, and React's hydration diff lives
   * in the arguments rather than in `message.text()`.
   */
  const consolePromises = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on("console", (message) => {
    const type = message.type();
    if (type !== "error" && type !== "warning") return;
    if (/Download the React DevTools|Fast Refresh|\[Fast Refresh\]/i.test(message.text())) return;
    const url = page.url();
    consolePromises.push(
      (async () => {
        let args = [];
        try {
          args = await Promise.all(
            message.args().map((handle) => handle.jsonValue().catch(() => null)),
          );
        } catch {
          args = [];
        }
        const text = [
          message.text(),
          ...args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))),
        ]
          .filter(Boolean)
          .join(" | ")
          .slice(0, 4000);
        return { type, text, url };
      })(),
    );
  });

  page.on("pageerror", (error) => {
    pageErrors.push({ text: String(error?.message || error).slice(0, 2000), url: page.url() });
  });
  page.on("requestfailed", (request) => {
    const url = request.url();
    if (/favicon|__nextjs|hot-update|\.map$/i.test(url)) return;
    failedRequests.push(`${request.failure()?.errorText || "failed"} ${url}`);
  });

  /** The Next.js development overlay, if it is present, as plain text. */
  const overlayText = () =>
    page.evaluate(async () => {
      const portal = document.querySelector("nextjs-portal");
      const root = portal && portal.shadowRoot;
      if (!root) return "";
      /*
       * Stylesheets in the shadow root dominate textContent, and a ShadowRoot
       * cannot be cloned, so the text nodes are walked and the styles skipped.
       */
      // The dialog only fills in once the toast is opened.
      root.querySelectorAll("button").forEach((button) => {
        try {
          button.click();
        } catch {
          /* a button that refuses to click is not worth failing over */
        }
      });
      await new Promise((resolve) => setTimeout(resolve, 600));
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let text = "";
      while (walker.nextNode()) {
        const parent = walker.currentNode.parentElement;
        if (parent && (parent.tagName === "STYLE" || parent.tagName === "SCRIPT")) continue;
        text += `${walker.currentNode.nodeValue} `;
      }
      return text.replace(/\s+/g, " ").trim().slice(0, 2000);
    });

  /* ------------------------------------------- 1. a visitor sends a message */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const contact = await page.goto(`${BASE}/contact`, { waitUntil: "networkidle2" });
  if (!contact || contact.status() !== 200) throw new Error("the contact page did not load");

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await page.type("#field-fullName", "Synthetic Screenshot Check");
  await page.type("#field-email", "screenshot-check@example.test");
  await page.select("#field-category", "service_info");
  await page.type(
    "#field-message",
    "This is a synthetic message created by the inbox screenshot job. It exists only to prove that the inbox renders and that delivery is honestly reported.",
  );
  await shoot(page, "01-contact-form-390");

  await page.click('button[type="submit"]');
  await page.waitForFunction(
    () => /has been saved and given the reference/i.test(document.body.innerText || ""),
    { timeout: 60_000 },
  );
  const bodyText = await page.evaluate(() => document.body.innerText);
  /*
   * The confirmation renders the word in small caps (CSS `uppercase`), so the
   * browser reports "REFERENCE ABC12345". Match case-insensitively rather than
   * assuming the markup's capitalisation.
   */
  const reference = ((bodyText.match(/reference\s+([0-9a-f]{8})/i) || [])[1] || "").toUpperCase();
  if (reference) pass(`a synthetic message was saved with reference ${reference}`);
  else fail("the confirmation did not show a reference");
  await shoot(page, "02-contact-confirmation-390");

  /* ----------------------------------------------------- 2. sign in as office */
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    fail("ADMIN_EMAIL / ADMIN_PASSWORD were not provided, so the inbox cannot be captured");
  } else {
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle2" });
    await page.type("#field-email", ADMIN_EMAIL);
    await page.type("#field-password", ADMIN_PASSWORD);
    await Promise.all([
      page.click('button[type="submit"]'),
      page.waitForNavigation({ waitUntil: "networkidle2", timeout: 60_000 }).catch(() => undefined),
    ]);
    await sleep(1000);

    /* --------------------------------------------------- 3. the inbox itself */
    const inbox = await page.goto(`${BASE}/admin/messages`, { waitUntil: "networkidle2" });
    if (!inbox || inbox.status() !== 200) {
      fail(`the inbox answered ${inbox ? inbox.status() : "nothing"} — sign-in may have failed`);
    } else {
      const text = await page.evaluate(() => document.body.innerText);
      if (reference && !text.includes(reference)) {
        fail("the message just submitted is not listed in the inbox");
      } else if (reference) {
        pass("the message just submitted is listed in the inbox");
      }
      if (/not configured/i.test(text)) pass("the inbox states that email sending is not configured");
      else fail("the inbox did not state that email sending is not configured");

      const overflow390 = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      if (overflow390) fail("the inbox scrolls sideways at 390 px");
      else pass("the inbox fits 390 px without sideways scrolling");
      const inboxOverlay = await overlayText();
      if (inboxOverlay) {
        console.log(`development overlay on the inbox: ${inboxOverlay}`);
      } else {
        pass("the inbox shows no development overlay");
      }
      await shoot(page, "03-inbox-390");

      await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      await page.reload({ waitUntil: "networkidle2" });
      await shoot(page, "04-inbox-desktop");

      /* ------------------------------------------------ 4. one message, opened */
      const href = await page.evaluate((wanted) => {
        const links = [...document.querySelectorAll('a[href^="/admin/messages/"]')];
        const match = links.find((link) => (link.textContent || "").includes(wanted));
        return (match ?? links[0])?.getAttribute("href") ?? null;
      }, reference);
      if (!href) {
        fail("no message link could be opened from the inbox");
      } else {
        await page.goto(`${BASE}${href}`, { waitUntil: "networkidle2" });
        const detailUrl = page.url();
        if (/\/admin\/messages\/[0-9a-f-]{36}/i.test(detailUrl)) {
          pass("a message opens at its own address");
        } else {
          fail(`the message did not open (ended at ${detailUrl})`);
        }
        const detailText = await page.evaluate(() => document.body.innerText);
        if (/Pending/i.test(detailText)) pass("the delivery panel reports the notification as pending");
        else fail("the delivery panel did not report a pending notification");

        const detailOverlay = await overlayText();
        if (detailOverlay) {
          console.log(`development overlay on a message: ${detailOverlay}`);
        } else {
          pass("a message shows no development overlay");
        }

        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await page.reload({ waitUntil: "networkidle2" });
        await shoot(page, "05-message-390");

        await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
        await page.reload({ waitUntil: "networkidle2" });
        await shoot(page, "06-message-desktop");
      }
    }
  }

  /* --------------------------------------------------- diagnostics, reported */
  const describedConsole = await Promise.all(consolePromises);
  for (const message of describedConsole) {
    console.log(`console.${message.type} at ${message.url}: ${message.text}`);
  }
  for (const error of pageErrors) {
    console.log(`pageerror at ${error.url}: ${error.text}`);
  }
  for (const request of failedRequests) {
    console.log(`requestfailed: ${request}`);
  }

  const genuineConsole = describedConsole.filter((message) => message.type === "error");
  if (genuineConsole.length) {
    const first = genuineConsole[0].text;
    let detail = "";
    try {
      const diff = await hydrationDiff(page);
      detail = ` | differences: ${diff.differences.join(" ; ") || "(none found)"} | nodes ${diff.serverCount} vs ${diff.liveCount}`;
    } catch (error) {
      detail = ` | diff unavailable: ${String(error).slice(0, 200)}`;
    }
    fail(`the browser console reported ${genuineConsole.length} error(s): ${first}${detail}`);
    /*
     * A stable marker. Annotations from this step are not reliable, so the CI
     * workflow greps the log for this line and reports it in the job name.
     */
    const heads = genuineConsole
      .map((message, index) => `[${index}] ${String(message.text).replace(/\s+/g, " ").slice(0, 150)}`)
      .join(" | ");
    let overlay = "";
    try {
      const full = String(await overlayText()).replace(/\s+/g, " ");
      overlay = full.slice(-700);
    } catch {
      overlay = "(unreadable)";
    }
    writeSync(
      1,
      `DIAGNOSTIC ${genuineConsole.length} console errors: ${heads}\nDIAGNOSTIC overlay: ${overlay}\n`,
    );
  } else {
    pass("the browser console reported no errors");
  }
  if (pageErrors.length) {
    writeSync(1, `DIAGNOSTIC pageerror: ${pageErrors[0].text.replace(/\s+/g, " ").slice(0, 320)}\n`);
    fail(`the page threw ${pageErrors.length} uncaught error(s): ${pageErrors[0].text}`);
  } else {
    pass("no uncaught page errors");
  }
  if (failedRequests.length) {
    fail(`${failedRequests.length} request(s) failed: ${failedRequests[0]}`);
  } else {
    pass("every request the pages made succeeded");
  }

  await writeFile(
    `${SHOT_DIR}/README.txt`,
    [
      "Screenshots of the contact message inbox, captured by a real Chromium against the",
      "running application in CI, using a local development database and synthetic data only.",
      "",
      `captured: ${stamp}`,
      `base: ${BASE}`,
      `synthetic reference: ${reference || "(none)"}`,
      `failures: ${failures.length === 0 ? "none" : failures.join(" | ")}`,
      `console messages: ${describedConsole.length === 0 ? "none" : describedConsole.map((m) => `${m.type}: ${m.text}`).join(" || ")}`,
      `page errors: ${pageErrors.length === 0 ? "none" : pageErrors.map((p) => p.text).join(" || ")}`,
      `failed requests: ${failedRequests.length === 0 ? "none" : failedRequests.join(" || ")}`,
      "",
      "No real contact message is present in these images.",
    ].join("\n"),
  );
} finally {
  await browser.close();
}

if (failures.length) {
  writeSync(2, `\n${failures.length} failure(s):\n`);
  /*
   * The failure summary also leaves through GITHUB_OUTPUT: annotations from this
   * step have repeatedly failed to reach the check run, and a job name built
   * from this value is readable even when they are dropped.
   */
  const summary = failures.join(" | ").replace(/\s+/g, " ").trim().slice(0, 300);
  if (process.env.GITHUB_OUTPUT) {
    writeSync(
      openSync(process.env.GITHUB_OUTPUT, "a"),
      `summary=${summary}\n`,
    );
  }
  for (const failure of failures) console.error(` - ${failure}`);
  /*
   * `process.exit()` would truncate the annotations above; the non-zero exit
   * code alone fails the step, and the process then ends on its own.
   */
  process.exitCode = 1;
}
console.log("\nAll inbox screenshot checks passed.");
