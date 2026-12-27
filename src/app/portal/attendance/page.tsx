import { requireActor } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { Badge, EmptyState, Stat } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";
import { OfflineCheckIn, type OpenSession } from "./offline-check-in";

export const metadata = { title: "My attendance" };
export const dynamic = "force-dynamic";

type Row = {
  sessionId: string;
  title: string;
  kind: string;
  occursOn: string;
  status: string;
  note: string | null;
  checkedInAt: string;
};

/**
 * A member's own attendance record.
 *
 * Self-service means *seeing* your own record — not editing it. Changing a register
 * is the church office's job, and every correction there is audited; allowing a
 * member to mark themselves present would make the register worthless.
 */
export default async function MyAttendancePage() {
  const actor = await requireActor("/portal/attendance");

  const rows = await q<Row>(
    `SELECT s.id AS "sessionId", s.title, s.kind,
            to_char(s.occurs_on, 'YYYY-MM-DD') AS "occursOn",
            r.status, r.note, r.checked_in_at AS "checkedInAt"
       FROM attendance_records r
       JOIN attendance_sessions s ON s.id = r.session_id
      WHERE r.profile_id = $1
      ORDER BY s.occurs_on DESC
      LIMIT 100`,
    [actor.id],
  );

  /*
   * Gatherings the member can still check in to: the last two weeks, minus any they
   * are already recorded at. Read-only here; the write happens in the server action,
   * which re-checks the window and the session itself.
   */
  const openSessions = await q<OpenSession>(
    `SELECT s.id, s.title, s.kind, to_char(s.occurs_on, 'YYYY-MM-DD') AS "occursOn"
       FROM attendance_sessions s
      WHERE s.occurs_on BETWEEN current_date - interval '14 days' AND current_date
        AND NOT EXISTS (
          SELECT 1 FROM attendance_records r
           WHERE r.session_id = s.id AND r.profile_id = $1
        )
      ORDER BY s.occurs_on DESC, s.title
      LIMIT 5`,
    [actor.id],
  );

  const present = rows.filter((row) => row.status === "present").length;
  const late = rows.filter((row) => row.status === "late").length;
  const absent = rows.filter((row) => row.status === "absent").length;
  const rate = present + late + absent === 0 ? 0 : Math.round(((present + late) / (present + late + absent)) * 100);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">My attendance</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Your own record, as the church office keeps it. The register is maintained by the office; if
          something looks wrong, ask them to correct it and the correction will be logged.
        </p>
      </header>

      <section className="card grid gap-6 p-5 sm:grid-cols-4">
        <Stat value={present} label="Present" />
        <Stat value={late} label="Late" />
        <Stat value={absent} label="Marked absent" />
        <Stat value={`${rate}%`} label="Times you were there" hint="Present or late, of the gatherings you were recorded at." />
      </section>

      {rows.length === 0 ? (
        <EmptyState
          title="No attendance recorded yet"
          body="Once the office records you at a service, your record appears here. Check in with an usher or the welcome desk on Sunday."
        />
      ) : (
        <ul className="card divide-y divide-line">
          {rows.map((row) => (
            <li key={row.sessionId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div>
                <p className="text-[13px] font-semibold text-fg">{row.title}</p>
                <p className="text-[11.5px] text-muted">
                  {row.occursOn} · {row.kind}
                  {row.note ? ` · ${row.note}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={row.status === "absent" ? "warn" : row.status === "late" ? "pending" : "success"}>
                  {row.status}
                </Badge>
                <span className="text-[10.5px] text-muted">{formatInTimezone(row.checkedInAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="card space-y-3 p-5">
        <div>
          <h2 className="font-display text-lg text-fg">Check in</h2>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-muted">
            This records <strong className="text-fg">you</strong>, for a gathering in the last two weeks. It is
            saved on this device first and sent when there is a connection, so it works in a building with no
            signal. The office can still correct your record, and the correction is logged.
          </p>
        </div>
        <OfflineCheckIn sessions={openSessions} />
      </section>

      <p className="text-[11px] leading-relaxed text-muted">
        Guests recorded at a service are not members and never appear in a member&rsquo;s own attendance.
        Only your own check-ins, and only the gathering and status, are stored on this device until they are
        sent; nothing else from your record is copied there.
      </p>
    </div>
  );
}
