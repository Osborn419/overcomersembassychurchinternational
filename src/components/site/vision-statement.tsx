/**
 * The vision, in the wording the church publishes.
 *
 * Each aim keeps its recorded source phrase internally; where the church owner
 * has authorised a rephrasing, the approved wording is what appears here.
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
          <li key={aim.spoken} className="flex gap-4">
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
              {aim.note && (
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{aim.note}</p>
              )}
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
        <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
          {MINISTRY_MEDIUM.repeatedExpressionNote}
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

      <p className="text-[11px] leading-relaxed text-muted">
        {VISION_SOURCE.attribution} · {VISION_SOURCE.recording}. The recorded wording is preserved for
        traceability; the published wording is approved by the church owner.
      </p>
    </div>
  );
}
