/**
 * Theme contrast tests.
 *
 * The owner's rule is that every theme must be genuinely usable: text pairs
 * must clear WCAG AA for normal text (4.5:1) in Light, in Dark, and in the
 * dark branch of System. Parsing the token blocks out of `globals.css` means
 * the test always checks what actually ships — retune a token and the test
 * tells you immediately which pair fell below the line.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

type Tokens = Record<string, string>;

/** Pull the `--t-*` custom properties out of one CSS rule block. */
function parseBlock(css: string, startMarker: string): Tokens {
  const start = css.indexOf(startMarker);
  assert.ok(start >= 0, `theme block ${startMarker} not found in globals.css`);
  const open = css.indexOf("{", start);
  let depth = 1;
  let end = open + 1;
  while (depth > 0 && end < css.length) {
    if (css[end] === "{") depth++;
    if (css[end] === "}") depth--;
    end++;
  }
  const body = css.slice(open + 1, end - 1);
  const tokens: Tokens = {};
  for (const [, name, value] of body.matchAll(/--(t-[\w-]+):\s*(#[0-9a-fA-F]{3,8})/g)) {
    tokens[name] = value;
  }
  return tokens;
}

function channel(value: number): number {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** WCAG 2 relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const full =
    hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two hex colours. */
function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [lighter, darker] = la >= lb ? [la, lb] : [lb, la];
  return (lighter + 0.05) / (darker + 0.05);
}

const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

const themes: Record<string, Tokens> = {
  light: parseBlock(css, '[data-theme="light"]'),
  dark: parseBlock(css, '[data-theme="dark"]'),
  // The dark branch System mode serves on a dark OS preference.
  "system-dark": parseBlock(css, '[data-theme="system"]'),
};

for (const tokens of Object.values(themes)) {
  assert.ok(tokens["t-fg"], "fg token missing");
  assert.ok(tokens["t-accent"], "accent token missing");
}

/** Text-on-surface pairs that carry normal-size reading text. */
const AA_PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ["body text on the canvas", "t-fg", "t-canvas"],
  ["body text on cards", "t-fg", "t-surface"],
  ["secondary text on cards", "t-fg-soft", "t-surface"],
  ["muted text on cards", "t-muted", "t-surface"],
  ["muted text on the subtle surface", "t-muted", "t-subtle"],
  ["muted text on the canvas (placeholders, hints)", "t-muted", "t-canvas"],
  ["accent text on the canvas (eyebrows, links)", "t-accent", "t-canvas"],
  ["accent text on cards", "t-accent", "t-surface"],
  ["accent pill text on the accent", "t-accent-fg", "t-accent"],
  ["inverted text on the foreground (skip link, selected chip)", "t-canvas", "t-fg"],
  ["band headline on the band", "t-band-fg", "t-band"],
  ["band muted text on the band", "t-band-muted", "t-band"],
  ["band accent on the band", "t-band-accent", "t-band"],
  ["success text on its ground", "t-ok-fg", "t-ok-bg"],
  ["warning text on its ground", "t-warn-fg", "t-warn-bg"],
  ["danger text on its ground", "t-danger-fg", "t-danger-bg"],
  ["info text on its ground", "t-info-fg", "t-info-bg"],
];

for (const [themeName, tokens] of Object.entries(themes)) {
  for (const [label, fg, bg] of AA_PAIRS) {
    test(`${themeName}: ${label} clears WCAG AA (4.5:1)`, () => {
      const fgValue = tokens[fg];
      const bgValue = tokens[bg];
      assert.ok(fgValue, `${themeName} is missing ${fg}`);
      assert.ok(bgValue, `${themeName} is missing ${bg}`);
      const ratio = contrast(fgValue, bgValue);
      assert.ok(
        ratio >= 4.5,
        `${themeName} ${fg} on ${bg} is ${ratio.toFixed(2)}:1 — below the 4.5:1 AA line`,
      );
    });
  }
}

test("the light band is a light surface, never a dark panel", () => {
  // The owner's rule: Light mode must not contain sections that look dark.
  // The band plane is the widest decorative surface in the app (hero, page
  // headers, auth panel, portal header cards), so its luminance must sit
  // well above the mid line.
  assert.ok(luminance(themes.light["t-band"]) > 0.75, "light band must be a light surface");
  assert.ok(luminance(themes.light["t-canvas"]) > 0.9, "light canvas must be near-white");
  assert.equal(themes.light["t-band-fg"].toLowerCase(), "#0a1224", "band text in light is dark ink");
});

test("the dark band is a lifted navy, never black, with light text", () => {
  assert.ok(luminance(themes.dark["t-band"]) < 0.05, "dark band must be a dark surface");
  assert.ok(luminance(themes.dark["t-fg"]) > 0.8, "dark text colour must be near-white");
});

test("the accent is the deep readable gold in Light and the pale gold in Dark", () => {
  assert.equal(themes.light["t-accent"].toLowerCase(), "#82622a");
  assert.equal(themes.dark["t-accent"].toLowerCase(), "#e4ce9b");
  assert.equal(themes["system-dark"]["t-accent"].toLowerCase(), "#e4ce9b");
  assert.equal(themes.light["t-canvas"].toLowerCase(), "#fbfcfd");
  assert.equal(themes.light["t-subtle"].toLowerCase(), "#f4f6f8");
  assert.equal(themes.light["t-surface"].toLowerCase(), "#ffffff");
  assert.equal(themes.light["t-fg"].toLowerCase(), "#070b16");
  assert.equal(themes.light["t-fg-soft"].toLowerCase(), "#2c3040");
  assert.equal(themes.light["t-muted"].toLowerCase(), "#616675");
  assert.equal(themes.dark["t-canvas"].toLowerCase(), "#070b16");
  assert.equal(themes.dark["t-surface"].toLowerCase(), "#0e1729");
  assert.equal(themes.dark["t-raised"].toLowerCase(), "#131f36");
  assert.equal(themes.dark["t-fg"].toLowerCase(), "#f2f4f8");
  assert.equal(themes.dark["t-fg-soft"].toLowerCase(), "#d5dae4");
  assert.equal(themes.dark["t-muted"].toLowerCase(), "#9aa4b8");
});
