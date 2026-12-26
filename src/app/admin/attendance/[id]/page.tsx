import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Stat, ButtonLink } from "@/components/ui";
import {
  CheckInForm,
  CorrectAttendanceForm,
  RemoveRecordForm,
} from "@/components/admin/ops-forms";
import { getSession, listRecords, memberOptions, summarise } from "@/lib/ops/attendance";
import { formatInTimezone } from "@/lib/academy/periods";

export const dynamic = "force-dynamic";

export default async function AttendanceSessionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("attendance.manage");
  const { id } = await params;
  const session = await getSession(id);
  if (!session) notFound();
  const [records, members] = await Promise.all([listRecords(id), memberOptions()]);
  const stats = summarise(records);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/attendance" className="text-[11.5px] font-medium text-muted hover:text-fg">
          ← Attendance
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl text-fg">{session.title}</h1>
          <Badge tone="neutral">{session.kind}</Badge>
        </div>
        <p className="mt-1 text-[13px] text-muted">
          {session.occursOn}
          {session.notes ? ` · ${session.notes}` : ""}
        </p>
      </div>

      <section className="card grid gap-6 p-5 sm:grid-cols-4">
        <Stat value={stats.present} label="Present" />
        <Stat value={stats.late} label="Late" />
        <Stat value={stats.guests} label="Guests" />
        <Stat value={`${stats.attendanceRate}%`} label="Showed up" hint="Present or late, of everyone on the register." />
      </section>

      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.4fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Check someone in</h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            Recording the same member twice updates their status instead of adding a second line.
          </p>
          <div className="mt-4">
            {members.length === 0 ? (
              <EmptyState title="No active members" body="Member accounts appear here once they are approved." />
            ) : (
              <CheckInForm sessionId={session.id} members={members} />
            )}
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Register ({records.length})</h2>
            <ButtonLink href={`/admin/attendance/${session.id}/print`} variant="outline" size="sm">
              Print
            </ButtonLink>
          </div>
          {records.length === 0 ? (
            <div className="p-5">
              <EmptyState title="The register is empty" body="Check in the first person on the left." />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {records.map((record) => (
                <li key={record.id} className="space-y-2 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-fg">{record.displayName}</p>
                    {record.isGuest && <Badge tone="gold">Guest</Badge>}
                    <Badge tone={record.status === "absent" ? "warn" : record.status === "late" ? "pending" : "success"}>
                      {record.status}
                    </Badge>
                    <span className="text-[10.5px] text-muted">{formatInTimezone(record.checkedInAt)}</span>
                  </div>
                  {record.note && <p className="text-[11.5px] text-muted">{record.note}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <CorrectAttendanceForm recordId={record.id} current={record.status} />
                    <RemoveRecordForm recordId={record.id} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
