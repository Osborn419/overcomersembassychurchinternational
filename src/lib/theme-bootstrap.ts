/**
 * The inline script that applies the stored theme before the first paint.
 *
 * Why it lives here, and not in the component
 * -------------------------------------------
 * The Content-Security-Policy allows this script by **hash**, so middleware
 * needs the exact text and the digest at request time, while the layout needs
 * the text to render. A single module, imported by both, is the only way to
 * guarantee they cannot drift apart.
 *
 * Why a hash and not a nonce
 * --------------------------
 * Nonces are the better tool for scripts whose text changes. This one is a
 * constant, and a nonce on it caused a real hydration failure: the browser
 * deliberately hides the `nonce` attribute once a script has been parsed
 * (`getAttribute("nonce")` returns an empty string, to stop CSS from exfiltrating
 * it), so React compared `nonce="b3cb1d…"` on the server against `nonce=""` on
 * the client and reported every page as a hydration mismatch. A hash leaves no
 * attribute to differ.
 *
 * `THEME_BOOTSTRAP_HASH` is checked against `THEME_BOOTSTRAP` by
 * `theme-bootstrap.test.ts`: edit the script and the test tells you the new
 * digest instead of the CSP silently blocking it.
 */

export const STORAGE_KEY = "oeci.theme";

export const THEME_BOOTSTRAP = `(function(){try{var k="${STORAGE_KEY}",v=localStorage.getItem(k);document.documentElement.setAttribute("data-theme",(v==="light"||v==="dark"||v==="system")?v:"system");}catch(e){document.documentElement.setAttribute("data-theme","system");}})();`;

/** `sha256-` + base64 of `THEME_BOOTSTRAP`, as CSP expects it. */
export const THEME_BOOTSTRAP_HASH = "sha256-Ow98/TtoL9DTynf6ljxpr2iM8g0APh6VdWUBDLxTGrE=";
