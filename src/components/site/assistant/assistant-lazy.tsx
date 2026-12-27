"use client";

import dynamic from "next/dynamic";

/*
 * Loads the assistant's code only when it is actually shown.
 *
 * The enablement decision belongs to the server (`OECI_PUBLIC_ASSISTANT_ENABLED`,
 * read in the site layout), but the widget is a 542-line client component, and a
 * static import pulled it into every public page's first payload even when the
 * church had switched it off. As a lazy client import the chunk is fetched only
 * when the flag is on, and never at all when it is off. `ssr: false` is what
 * makes this a true post-hydration fetch — the launcher is a floating button in
 * a fixed corner, so there is no layout shift when it appears.
 */
const AssistantWidget = dynamic(
  () => import("./assistant-widget").then((m) => ({ default: m.AssistantWidget })),
  { ssr: false, loading: () => null },
);

export function AssistantLazy() {
  return <AssistantWidget />;
}
