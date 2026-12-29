/**
 * A minimal stand-in for `next/link`, used only by component tests.
 *
 * The real component is a client-side router link. In a test there is no Next.js
 * runtime to provide one, and a plain `<a>` renders exactly the same markup a
 * visitor's browser would receive for a server-rendered page. Tests that render
 * an interior page therefore map `next/link` to this file before importing it,
 * so the assertion is made against real rendered output rather than source text.
 */
import React from "react";

export default function Link({ children, href, ...rest }) {
  return React.createElement("a", { href: typeof href === "string" ? href : "#", ...rest }, children);
}
