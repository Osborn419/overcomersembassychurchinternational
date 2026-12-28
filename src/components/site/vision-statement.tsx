/**
 * The vision, in the wording the church publishes.
 *
 * Visitors read the approved wording and nothing else. How that wording was
 * arrived at — the recorded phrase, who authorised it, how it is traced back to
 * the Head Pastor's recording — is internal editorial history and lives in
 * `docs/content/`, never in rendered output. `visionPublicWording()` is the only
 * thing that decides what appears here.
 *
 * This is a server component with no interactivity: the vision is a statement,
 * and it must be readable (and indexable) without JavaScript.
 */
import {
  MINISTRY_MEDIUM,
  MISSION_NOTE,
  MISSION_STATEMENT,
  VISION_AIMS,
  VISION_SOURCE,
  visionPublicWording,
} from "@/lib/vision";

export function VisionStatement() {
  return (
    <div className="space-y-8">
      <ol className="space-y-4">
        {VISION_AIMS.map((aim, index) => (
          // Keyed on the published wording, not on `aim.spoken`. React writes the
          // key into the RSC payload, so keying on the recorded phrase would put
          // it in the page source even though it is never displayed.
          <li key={visionPublicWording(aim)} className="flex gap-4">
            <span
              aria-hidden
              className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[color:var(--t-accent)]/40 font-display text-[13px] text-[color:var(--t-accent)]"
            >
              {index + 1}
            </span>
            <div>
              <p className="text-[15.5px] leading-relaxed text-fg">
                <span aria-hidden className="text-muted">“</span>
                {visionPublicWording(aim)}
                <span aria-hidden className="text-muted">”</span>
                {aim.awaitingConfirmation && (
                  <span className="ml-2 rounded-full border border-[color:var(--t-warn-bd,#e8d9b0)] bg-[color:var(--t-warn-bg,#fbf5e6)] px-2 py-0.5 align-middle text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[color:var(--t-warn-fg,#6b5314)]">
                    Awaiting his confirmation
                  </span>
                )}
              </p>
              {/*
                No per-aim note is rendered. An earlier version printed the
                editorial history of each aim here; that belongs in internal
                documentation, not on a public page.
              */}
            </div>
          </li>
        ))}
      </ol>

      <div className="rounded-[16px] border border-rule bg-surface p-5">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
          The ministry medium
        </p>
        <p className="mt-2 font-display text-[1.35rem] leading-tight text-fg">
          {MINISTRY_MEDIUM.name}
        </p>
        <p className="mt-2 text-[13px] leading-relaxed text-fg-soft">
          “{MINISTRY_MEDIUM.repeatedExpression}”
        </p>
      </div>

      <div className="rounded-[16px] border border-dashed border-rule bg-subtle p-5">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted">
          Mission statement
        </p>
        {MISSION_STATEMENT ? (
          <p className="mt-2 text-[13.5px] leading-relaxed text-fg-soft">{MISSION_STATEMENT}</p>
        ) : (
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{MISSION_NOTE}</p>
        )}
      </div>

      {/*
        Attribution only. The recording reference and the note about how the
        published wording was approved are internal editorial history and are not
        shown to visitors.
      */}
      <p className="text-[11px] leading-relaxed text-muted">{VISION_SOURCE.attribution}</p>
    </div>
  );
}
