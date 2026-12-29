import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth/guards";
import { queryOne } from "@/lib/db";
import { LogoMark } from "@/components/brand/logo";
import { CHURCH } from "@/lib/church";
import { periodLabel, formatInTimezone } from "@/lib/academy/periods";
import { PrintButton } from "@/components/portal/print-button";

export const dynamic = "force-dynamic";

export default async function CertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor("/portal/achievements");

  const record = await queryOne<{
    id: string;
    profile_id: string;
    code: string;
    label: string;
    period: string | null;
    awarded_at: string;
    certificate_no: string | null;
    full_name: string;
    display_name: string | null;
  }>(
    `SELECT a.id, a.profile_id, a.code, a.label, a.period, a.awarded_at, a.certificate_no,
            p.full_name, p.display_name
       FROM achievements a JOIN profiles p ON p.id = a.profile_id
      WHERE a.id = $1`,
    [id],
  );

  // A member may only open their own certificate.
  if (!record || record.profile_id !== actor.id) notFound();

  const name = record.display_name?.trim() || record.full_name;
  const isMonthly = record.code.startsWith("monthly_");
  const place = record.code === "monthly_first" ? "First" : record.code === "monthly_second" ? "Second" : record.code === "monthly_third" ? "Third" : "";

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/portal/achievements" className="text-[11.5px] text-muted hover:text-fg">
            ← Achievements
          </Link>
          <h1 className="mt-1 font-display text-2xl text-fg">Certificate</h1>
        </div>
        <PrintButton />
      </div>

      <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-[color-mix(in oklab,var(--color-gold) 45%,var(--t-surface))] bg-surface shadow-[0_20px_60px_-30px_rgba(7,11,22,0.35)] print:shadow-none">
        <div className="relative bg-band px-8 py-10 text-center text-band-fg">
          <div className="grain absolute inset-0" />
          <div className="absolute inset-x-8 bottom-0 h-px bg-gradient-to-r from-transparent via-gold to-transparent" />
          <div className="relative flex flex-col items-center">
            <LogoMark size={54} className="text-band-fg" />
            <p className="mt-5 text-[9.5px] font-semibold uppercase tracking-[0.34em] text-band-accent">
              {CHURCH.name}
            </p>
            <p className="mt-1 text-[8.5px] uppercase tracking-[0.3em] text-band-muted">
              {CHURCH.motto}
            </p>
          </div>
        </div>

        <div className="px-8 py-10 text-center sm:px-14">
          <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-gold-deep">
            Certificate of recognition
          </p>
          <p className="mt-6 text-[12px] uppercase tracking-[0.2em] text-muted">Awarded to</p>
          <p className="mt-2 font-display text-[2rem] leading-tight text-fg">{name}</p>

          <div className="mx-auto mt-6 h-px w-24 bg-gold/50" />

          <p className="mt-6 text-[14px] leading-relaxed text-muted">
            {isMonthly
              ? `For achieving ${place.toLowerCase()} place in the Overcomers Teaching Academy for ${periodLabel(record.period ?? "")}.`
              : record.label}
          </p>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            Recognition reflects participation in learning activities and is never a measure of
            spiritual worth. Awarded after review and approval by the Head Pastor.
          </p>

          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            <div>
              <p className="font-display text-[15px] text-fg">{CHURCH.headPastor.name}</p>
              <div className="mt-1.5 h-px bg-line" />
              <p className="mt-1.5 text-[10px] uppercase tracking-[0.18em] text-muted">
                Head Pastor
              </p>
            </div>
            <div>
              <p className="font-display text-[15px] text-fg">
                {formatInTimezone(record.awarded_at)}
              </p>
              <div className="mt-1.5 h-px bg-line" />
              <p className="mt-1.5 text-[10px] uppercase tracking-[0.18em] text-muted">
                Date awarded
              </p>
            </div>
          </div>

          {record.certificate_no && (
            <p className="mt-8 text-[10px] tracking-[0.18em] text-muted">
              Certificate no. {record.certificate_no}
            </p>
          )}
        </div>
      </div>

      <p className="no-print text-center text-[11.5px] text-muted">
        Use Print to save as PDF or to print a copy for framing.
      </p>
    </div>
  );
}
