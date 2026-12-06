export function VerseBand() {
  return (
    <section className="relative overflow-hidden border-y border-[color:var(--t-band-rule)] bg-band py-20 text-center text-band-fg">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-60">
        <div className="absolute left-1/2 top-0 h-64 w-[38rem] -translate-x-1/2 rounded-full bg-[var(--color-gold)]/[0.07] blur-3xl" />
      </div>
      <div className="container-page relative max-w-3xl">
        <p className="eyebrow text-[color:var(--t-band-accent)]">The Word stands</p>
        <blockquote className="mt-5 font-display text-[1.6rem] leading-[1.35] text-band-fg sm:text-[2.1rem]">
          &ldquo;Yet in all these things we are more than conquerors through Him who loved
          us.&rdquo;
        </blockquote>
        <cite className="mt-5 block text-[11px] font-semibold uppercase not-italic tracking-[0.28em] text-[color:var(--t-band-accent)]">
          Romans 8:37
        </cite>
        <div className="mx-auto mt-8 h-px w-24 bg-gradient-to-r from-transparent via-gold to-transparent" />
      </div>
    </section>
  );
}
