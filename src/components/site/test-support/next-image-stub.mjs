/**
 * A minimal stand-in for `next/image`, used only by component tests.
 *
 * The real component is an optimising `<img>` wrapper that needs the Next.js
 * runtime. In a test there is none, and a plain `<img>` is what the browser
 * receives for a server-rendered page, so tests that import a page module map
 * `next/image` to this file. It renders the same markup the assertions care
 * about — the page's text.
 */
import React from "react";

export default function Image({ alt = "", src, ...rest }) {
  return React.createElement("img", { alt, src: typeof src === "string" ? src : "", ...rest });
}
