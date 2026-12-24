import type { ReactNode } from "react";

/**
 * Interior page hero — the single shared masthead for every interior page.
 *
 * Two earlier attempts got this wrong in opposite directions: first a hard-coded
 * navy gradient (dark in every theme), then a tokenised navy band (dark in Light
 * by "design"). Neither is acceptable — in Light mode this must read as a light
 * page that happens to have a distinguished opening.
 *
 * It now paints from the band token, which is a cool near-white in Light and a
 * lifted navy in Dark, with typography and accents carrying the OECI identity in
 * both. The only decoration is a thin gold rule and a single soft wash, which
 * stay legible on either ground.
 */
export function PageHero({
  eyebrow,
  title,
  intro,
  aside,
  caption,
  children,
}: {
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  aside?: ReactNode;
  caption?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="relative isolate overflow-hidden border-b border-[color:var(--t-band-rule)] bg-band pb-14 pt-[calc(var(--header-h)+var(--preview-bar-h,0px)+56px)] text-band-fg sm:pb-16">
      <div aria-hidden className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(120%_120%_at_18%_-30%,var(--t-band-soft)_0%,var(--t-band)_58%,var(--t-band)_100%)]" />
        <div className="grain absolute inset-0 opacity-40" />
        <div className="absolute -right-20 top-0 h-72 w-72 rounded-full bg-[var(--color-gold)]/[0.07] blur-3xl" />
        <div className="absolute -left-24 bottom-0 h-56 w-56 rounded-full bg-[var(--color-gold)]/[0.04] blur-3xl" />
      </div>

      <div className="container-page relative">
        <div className="flex flex-col gap-9 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <div className="max-w-2xl">
            {eyebrow && (
              <p className="flex items-center gap-3 text-[10.5px] font-semibold uppercase tracking-[0.32em] text-[color:var(--t-band-accent)]">
                <span className="h-px w-8 bg-[color:var(--t-band-accent)]/60" />
                {eyebrow}
              </p>
            )}
            <h1 className="mt-5 font-display text-[2.1rem] font-medium leading-[1.08] tracking-[-0.015em] text-band-fg sm:text-[2.85rem]">
              {title}
            </h1>
            {intro && (
              <div className="mt-5 max-w-xl text-[15px] leading-relaxed text-band-muted">{intro}</div>
            )}
            {caption && (
              <p className="mt-4 max-w-xl font-display text-[15px] italic leading-relaxed text-band-muted">
                {caption}
              </p>
            )}
            {children && <div className="mt-8">{children}</div>}
          </div>
          {aside && <div className="shrink-0 lg:pb-1">{aside}</div>}
        </div>
      </div>
    </section>
  );
}
