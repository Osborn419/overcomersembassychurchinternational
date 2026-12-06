"use client";

/**
 * Theme system.
 *
 * Three settings: `system` (default), `light`, `dark`.
 *
 * How it works
 * ------------
 * The chosen setting is written to `data-theme` on <html>. CSS resolves the
 * `--t-*` custom properties from that attribute, so every component that uses
 * a semantic token (`bg-surface`, `text-fg`, …) repaints without any JavaScript
 * touching individual elements.
 *
 * `system` is not a fourth palette: it is the literal string "system", and a
 * `@media (prefers-color-scheme: dark)` block in globals.css supplies the dark
 * values for that attribute. When the OS changes, the page follows with no
 * listener required.
 *
 * Avoiding the flash
 * ------------------
 * `ThemeScript` is inlined in <head> and runs before first paint. It reads the
 * stored preference and sets `data-theme` synchronously, so the first frame is
 * already correct. Without it the page would paint light, then snap to dark.
 *
 * Persistence is `localStorage` under a single key. If storage is unavailable
 * (private mode, disabled cookies) the setter still updates the DOM for the
 * session; it just won't be remembered.
 */

import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";

const STORAGE_KEY = "oeci.theme";

type ThemeContextValue = {
  theme: ThemeChoice;
  setTheme: (next: ThemeChoice) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: "system",
  setTheme: () => {},
});

function readStored(): ThemeChoice {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    /* storage blocked — fall through to the default */
  }
  return "system";
}

/**
 * Runs before first paint to apply the stored theme.
 *
 * The site is served under a strict Content-Security-Policy with a per-request
 * nonce and no `unsafe-inline` for scripts, so this block must carry the nonce
 * issued by middleware — otherwise the browser refuses to execute it and the
 * page flashes light before snapping to the chosen theme.
 */
const THEME_BOOTSTRAP = `(function(){try{var k="${STORAGE_KEY}",v=localStorage.getItem(k);document.documentElement.setAttribute("data-theme",(v==="light"||v==="dark"||v==="system")?v:"system");}catch(e){document.documentElement.setAttribute("data-theme","system");}})();`;

export function ThemeScript({ nonce }: { nonce?: string }) {
  return (
    <script
      nonce={nonce}
      // Static, developer-authored string with no interpolated user input.
      dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }}
    />
  );
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Start on "system" so server and first client render agree; the inline
  // script has already painted the right palette, and the effect below syncs
  // this state to the stored value without causing a flash.
  const [theme, setThemeState] = useState<ThemeChoice>("system");

  useEffect(() => {
    setThemeState(readStored());
  }, []);

  const setTheme = useCallback((next: ThemeChoice) => {
    setThemeState(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* not remembered, but applied */
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
