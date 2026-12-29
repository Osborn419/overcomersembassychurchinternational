import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, SectionHeading, Stat } from "@/components/ui";
import { OpenSessionForm } from "@/components/admin/ops-forms";
import { listSessions, monthlyAttendance, sessionSummary, summarise } from "@/lib/ops/attendance";

export const metadata = { title: "Attendance" };
export const dynamic = "force-dynamic";

export default async function AttendancePage() {
  await requireAdmin("attendance.manage");
  const [sessions, months] = await Promise.all([listSessions(25), monthlyAttendance(6)]);
  const totals = summarise(
    sessions.flatMap((session) =>
      Array.from({ length: session.present }, () => ({ status: "present" as const, isGuest: false })).concat(
        Array.from({ length: session.guests }, () => ({ status: "present" as const, isGuest: true })),
      ),
    ),
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Attendance</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          A register for every service, programme and gathering. Members are checked in from their
          account; guests are recorded by name so they are never invented as members. Corrections
          need a reason and are written to the activity log.
        </p>
      </header>

      <section className="card grid gap-6 p-5 sm:grid-cols-3">
        <Stat value={sessions.length} label="Registers in the last six months" />
        <Stat value={totals.present} label="Present, most recent 25 registers" />
        <Stat value={totals.guests} label="Guests recorded" hint="Guests are never created as member accounts." />
      </section>

      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.4fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Open a register</h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            Do this before the service starts, so check-in is one tap.
          </p>
          <div className="mt-4">
            <OpenSessionForm />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Registers</h2>
          </div>
          {sessions.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No registers yet"
                body="Open the first register to start recording who is in the room."
              />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {sessions.map((session) => (
                <li key={session.id}>
                  <Link href={`/admin/attendance/${session.id}`} className="block px-5 py-3.5 hover:bg-subtle">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[12.5px] font-semibold text-fg">{session.title}</p>
                      <Badge tone="neutral">{session.kind}</Badge>
                      <Badge tone={session.present + session.late > 0 ? "success" : "neutral"}>
                        {sessionSummary(session)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11.5px] text-muted">
                      {session.occursOn}
                      {session.notes ? ` · ${session.notes}` : ""}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <SectionHeading title="Month by month" intro="Computed from the registers; empty months are omitted." />
        </div>
        <table className="w-full text-left text-[12.5px]">
          <thead className="bg-subtle text-[10.5px] uppercase tracking-[0.14em] text-muted">
            <tr>
              <th className="px-5 py-2.5 font-semibold">Month</th>
              <th className="px-5 py-2.5 font-semibold">Registers</th>
              <th className="px-5 py-2.5 font-semibold">Present or late</th>
              <th className="px-5 py-2.5 font-semibold">Guests</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {months.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-6 text-center text-muted">
                  Nothing recorded yet.
                </td>
              </tr>
            ) : (
              months.map((month) => (
                <tr key={month.month}>
                  <td className="px-5 py-2.5 text-fg">{month.month}</td>
                  <td className="px-5 py-2.5 text-muted">{month.sessions}</td>
                  <td className="px-5 py-2.5 text-muted">{month.present}</td>
                  <td className="px-5 py-2.5 text-muted">{month.guests}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
