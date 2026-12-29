import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { getSession, listRecords, summarise } from "@/lib/ops/attendance";
import { CHURCH } from "@/lib/church";

export const metadata = { title: "Attendance register", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * A printable register for the church office. Printing or "Save as PDF" in the
 * browser produces the paper copy; there is no PDF service to keep alive.
 */
export default async function AttendancePrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("attendance.manage");
  const { id } = await params;
  const session = await getSession(id);
  if (!session) notFound();
  const records = await listRecords(id);
  const stats = summarise(records);

  return (
    <div className="mx-auto max-w-3xl space-y-6 bg-surface p-8 print:p-0">
      <header className="border-b border-rule pb-4">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-muted">{CHURCH.name}</p>
        <h1 className="mt-1 font-display text-2xl text-fg">{session.title}</h1>
        <p className="mt-1 text-[12.5px] text-muted">
          {session.occursOn} · {stats.present} present, {stats.late} late, {stats.guests} guests
        </p>
      </header>

      <table className="w-full border-collapse text-left text-[12.5px]">
        <thead>
          <tr className="border-b border-rule text-[10.5px] uppercase tracking-[0.14em] text-muted">
            <th className="py-2 font-semibold">Name</th>
            <th className="py-2 font-semibold">Guest</th>
            <th className="py-2 font-semibold">Status</th>
            <th className="py-2 font-semibold">Note</th>
          </tr>
        </thead>
        <tbody>
          {records.length === 0 ? (
            <tr>
              <td colSpan={4} className="py-6 text-center text-muted">
                No one was recorded for this gathering.
              </td>
            </tr>
          ) : (
            records.map((record) => (
              <tr key={record.id} className="border-b border-line">
                <td className="py-2 text-fg">{record.displayName}</td>
                <td className="py-2 text-muted">{record.isGuest ? "Guest" : "Member"}</td>
                <td className="py-2 capitalize text-muted">{record.status}</td>
                <td className="py-2 text-muted">{record.note ?? ""}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <p className="text-[10.5px] leading-relaxed text-muted">
        Printed from the {CHURCH.name} administration area. This page contains personal data; keep it
        with the church records and shred it when it is no longer needed.
      </p>
    </div>
  );
}
