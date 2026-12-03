import type { ReactNode } from "react";

/** Interior page hero — consistent, quiet, and fast (no images to download). */
export function PageHero({
  eyebrow,
  title,
  intro,
  aside,
  children,
}: {
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden bg-ink pb-14 pt-[calc(var(--header-h)+52px)] text-white">
      <div aria-hidden className="absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(120%_120%_at_20%_-30%,#16233d_0%,#0b1428_50%,#070b16_100%)]" />
        <div className="grain absolute inset-0" />
        <div className="absolute -right-16 top-0 h-64 w-64 rounded-full bg-gold/[0.08] blur-3xl" />
      </div>
      <div className="container-page relative">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            {eyebrow && <p className="eyebrow text-gold-soft">{eyebrow}</p>}
            <h1 className="mt-4 font-display text-[2.15rem] leading-[1.1] text-white sm:text-[2.9rem]">
              {title}
            </h1>
            {intro && (
              <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/65">{intro}</p>
            )}
            {children && <div className="mt-7">{children}</div>}
          </div>
          {aside && <div className="shrink-0">{aside}</div>}
        </div>
      </div>
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold/40 to-transparent" />
    </section>
  );
}
