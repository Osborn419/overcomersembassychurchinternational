/**
 * Identity tests.
 *
 * Every fact the church actually supplied lives in `src/lib/church.ts`. These
 * tests fix those facts so that a later copy edit cannot soften a confirmed
 * service time back into "pending", drop one of the two approved giving
 * accounts, or publish a contact detail nobody supplied.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CHURCH,
  GIVING_ACCOUNTS,
  GIVING_SAFETY,
  PENDING_VERIFICATION,
  WEEKLY_SERVICES,
  formatServiceRange,
  formatServiceTime,
} from "./church";

test("the church is named, located and pastored as confirmed", () => {
  assert.equal(CHURCH.name, "Overcomers Embassy Church International");
  assert.equal(CHURCH.acronym, "OECI");
  assert.equal(CHURCH.headPastor.name, "Prophet Robert Darko Frimpong");
  assert.equal(CHURCH.motto, "WE ARE ON TOP");
  assert.equal(CHURCH.defaultTimezone, "Africa/Accra");
  assert.equal(CHURCH.defaultCurrency, "GHS");
  assert.equal(CHURCH.defaultLocale, "en-GH");
});

test("email and telephone are the supplied ones, dialable", () => {
  assert.equal(CHURCH.contact.email, "overcomersembassychurch@gmail.com");
  assert.equal(CHURCH.contact.phone, "+233 53 415 5343");
  assert.equal(CHURCH.contact.phoneDial, "+233534155343");
  assert.equal(CHURCH.contact.phoneDial.replace(/[^\d]/g, ""), "233534155343");
});

test("WhatsApp is the church's own line, in click-to-chat form", () => {
  assert.equal(CHURCH.contact.whatsapp, "+233 53 415 5343");
  assert.equal(CHURCH.contact.whatsapp, CHURCH.contact.phone);
  assert.equal(CHURCH.contact.whatsappDial, "233534155343");
  assert.equal(CHURCH.contact.whatsappUrl, "https://wa.me/233534155343");

  // The link must carry exactly the dial form: no plus sign, no spaces, https only.
  const url = new URL(CHURCH.contact.whatsappUrl);
  assert.equal(url.protocol, "https:");
  assert.equal(url.hostname, "wa.me");
  assert.equal(url.pathname, "/233534155343");
  assert.equal(CHURCH.contact.whatsappDial.includes("+"), false);
  assert.equal(CHURCH.contact.phoneDial.replace(/[^\d]/g, ""), CHURCH.contact.whatsappDial);
});

test("nothing unsupplied has been invented for contact details", () => {
  assert.equal(CHURCH.contact.postalAddress, "");
  // No social account is referenced anywhere in the identity module.
  assert.doesNotMatch(JSON.stringify(CHURCH).toLowerCase(), /facebook|instagram|tiktok|twitter/);
  assert.equal(CHURCH.websiteStatus, "deployment_url_only");
});

test("the weekly schedule is the confirmed one, in Ghana time", () => {
  assert.equal(WEEKLY_SERVICES.length, 2);

  const sunday = WEEKLY_SERVICES.find((service) => service.key === "sunday-morning");
  assert.ok(sunday);
  assert.equal(sunday.dayOfWeek, 1);
  assert.equal(sunday.start, "08:20");
  assert.equal(sunday.end, "10:30");
  assert.equal(sunday.timezone, "Africa/Accra");
  assert.equal(formatServiceRange(sunday.start, sunday.end), "8:20 AM – 10:30 AM");

  const wednesday = WEEKLY_SERVICES.find((service) => service.key === "wednesday-midweek");
  assert.ok(wednesday);
  assert.equal(wednesday.dayOfWeek, 4);
  assert.equal(wednesday.start, "19:20");
  assert.equal(wednesday.end, "21:00");
  assert.equal(wednesday.timezone, "Africa/Accra");
  assert.equal(formatServiceRange(wednesday.start, wednesday.end), "7:20 PM – 9:00 PM");

  for (const service of WEEKLY_SERVICES) {
    assert.ok(service.name.length > 0);
    assert.ok(service.note.length > 0);
  }
});

test("both approved giving accounts are published, with the names donors must see", () => {
  assert.equal(GIVING_ACCOUNTS.length, 2);

  const personal = GIVING_ACCOUNTS.find((account) => account.number === "0244882105");
  assert.ok(personal);
  assert.equal(personal.network, "MTN Mobile Money");
  assert.equal(personal.registeredName, "ROBERT DARKO FRIMPONG");
  assert.equal(personal.heldBy, "Head Pastor");

  const church = GIVING_ACCOUNTS.find((account) => account.number === "0241062862");
  assert.ok(church);
  assert.equal(church.network, "MTN Mobile Money");
  assert.equal(church.registeredName, "OVERCOMERS EMBASSY CHURCH INTERNATIONAL");
  assert.equal(church.heldBy, "Church account");

  const numbers = GIVING_ACCOUNTS.map((account) => account.number);
  assert.deepEqual(numbers, ["0244882105", "0241062862"]);
  for (const number of numbers) assert.match(number, /^\d{10}$/);
});

test("the giving warning covers the name check, the never-ask rule and the office number", () => {
  const text = [GIVING_SAFETY.headline, GIVING_SAFETY.body, GIVING_SAFETY.neverAsk, GIVING_SAFETY.reference]
    .join(" ")
    .toLowerCase();

  assert.match(text, /name/);
  assert.match(text, /matches the name beside the number/);
  assert.ok(text.includes("pin"));
  assert.ok(text.includes("otp"));
  assert.ok(text.includes("card number"));
  assert.ok(GIVING_SAFETY.body.includes(CHURCH.contact.phone));

  for (const account of GIVING_ACCOUNTS) {
    assert.ok(GIVING_SAFETY.body.includes(account.registeredName), account.number);
  }
});

test("the gaps inventory no longer claims supplied facts are missing", () => {
  assert.doesNotMatch(PENDING_VERIFICATION.serviceTimes!.needs, /not (yet )?supplied/i);
  assert.match(PENDING_VERIFICATION.serviceTimes!.needs, /current location's weekly schedule .* is confirmed/i);
  assert.match(PENDING_VERIFICATION.branches!.needs, /single current location/i);
  assert.doesNotMatch(PENDING_VERIFICATION.branches!.needs, /every branch/i);
  assert.match(PENDING_VERIFICATION.giving!.needs, /two approved MTN Mobile Money accounts are published/i);
  assert.match(
    PENDING_VERIFICATION.contact!.needs,
    /email, telephone and WhatsApp number are published/i,
  );
  assert.match(PENDING_VERIFICATION.contact!.subject, /postal address/i);
  assert.doesNotMatch(PENDING_VERIFICATION.contact!.subject, /whatsapp/i);
});

test("service times are formatted without a timezone shift", () => {
  assert.equal(formatServiceTime("00:00:00"), "12:00 AM");
  assert.equal(formatServiceTime("12:00:00"), "12:00 PM");
  assert.equal(formatServiceTime("23:59:00"), "11:59 PM");
  assert.equal(formatServiceTime(null), null);
  assert.equal(formatServiceTime("not-a-time"), null);
  assert.equal(formatServiceRange("08:20:00", null), "8:20 AM");
  assert.equal(formatServiceRange(null, "10:30:00"), null);
});

/* --------------------------------------------- one representation of contact */

test("the church's contact details agree with one another", () => {
  const digits = (value: string) => value.replace(/[^\d]/g, "");
  assert.equal(digits(CHURCH.contact.phone), "233534155343");
  assert.equal(CHURCH.contact.phoneDial, "+233534155343");
  assert.equal(digits(CHURCH.contact.whatsapp), "233534155343");
  assert.equal(CHURCH.contact.whatsappDial, "233534155343");
  assert.equal(CHURCH.contact.whatsappUrl, `https://wa.me/${CHURCH.contact.whatsappDial}`);
  assert.equal(CHURCH.contact.email, "overcomersembassychurch@gmail.com");
});

test("no component hard-codes a contact value that could drift from church.ts", async () => {
  /*
   * The assistant widget used to carry its own copy of the WhatsApp URL, the
   * telephone number and the email address. A copy is how a page ends up pointing
   * at a number the church has changed — or at a plain typo, which is exactly what
   * a report of "wa.me/233534153543" would have produced. Every contact value must
   * now come from `CHURCH.contact`.
   */
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");

  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith(".test.ts")) files.push(path);
    }
  };
  walk("src");

  const offenders: string[] = [];
  for (const file of files) {
    if (file.endsWith(join("lib", "church.ts"))) continue;
    const source = readFileSync(file, "utf8");
    if (/wa\.me\/\d{6,}/.test(source)) offenders.push(`${file}: a wa.me URL is written out`);
    if (/tel:\+?\d{6,}/.test(source)) offenders.push(`${file}: a tel: number is written out`);
    if (/233\s?53\s?415\s?5343/.test(source)) offenders.push(`${file}: the number is written out`);
    if (/overcomersembassychurch@gmail\.com/.test(source) && !file.includes("help.ts")) {
      offenders.push(`${file}: the email address is written out`);
    }
  }

  assert.deepEqual(offenders, [], `contact details must come from CHURCH.contact:\n${offenders.join("\n")}`);
});
