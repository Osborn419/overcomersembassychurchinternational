import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice, Stat } from "@/components/ui";
import { StreamForm, StreamStateForm } from "@/components/admin/ops-forms";
import { bannerFor, listStreams, resolveState } from "@/lib/ops/live";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Live section" };
export const dynamic = "force-dynamic";

/**
 * The admin screen for the Live section. The panel at the top shows exactly what
 * a visitor sees right now, computed by the same function the public page uses —
 * so an administrator cannot set a state the public page will contradict.
 */
export default async function LiveAdminPage() {
  await requireAdmin("live.manage");
  const streams = await listStreams(40);
  const now = new Date();
  const current = streams.find((stream) => stream.isPublished && resolveState(stream, now) === "live")
    ?? streams.find((stream) => stream.isPublished) ?? null;
  const preview = bannerFor(current, now);
  const nextUp = streams
    .filter((stream) => stream.isPublished && resolveState(stream, now) === "upcoming")
    .sort((a, b) => String(a.scheduledStart).localeCompare(String(b.scheduledStart)))[0] ?? null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Live section</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          The public page only says <strong>LIVE NOW</strong> while a published stream is inside its
          scheduled window. After the end time it reverts to “off air” on its own, so an administrator
          who forgets to take the service down cannot leave a false claim on the site.
        </p>
      </header>

      <section className="card p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[13px] font-semibold text-fg">What the site shows right now</h2>
          <Badge tone={preview.state === "live" ? "success" : preview.state === "upcoming" ? "pending" : "neutral"}>
            {preview.state === "live" ? "LIVE NOW" : preview.state === "upcoming" ? "UPCOMING" : preview.state === "recorded" ? "RECORDING" : "OFF AIR"}
          </Badge>
        </div>
        <p className="mt-2 font-display text-lg text-fg">{preview.heading}</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{preview.body}</p>
        <p className="mt-2 text-[11px] text-muted">
          Next scheduled: {nextUp && nextUp.scheduledStart ? formatInTimezone(nextUp.scheduledStart) : "nothing scheduled"}
        </p>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Add a stream</h2>
          <div className="mt-4">
            <StreamForm />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Streams ({streams.length})</h2>
          </div>
          {streams.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No streams yet"
                body="Add the next service with its start and end time. Nothing appears publicly until it is published."
              />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {streams.map((stream) => {
                const state = resolveState(stream, now);
                return (
                  <li key={stream.id} className="space-y-2 px-5 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[12.5px] font-semibold text-fg">{stream.title}</p>
                      <Badge tone={state === "live" ? "success" : state === "upcoming" ? "pending" : "neutral"}>
                        {state.replace("_", " ")}
                      </Badge>
                      <Badge tone={stream.isPublished ? "gold" : "neutral"}>
                        {stream.isPublished ? "Public" : "Hidden"}
                      </Badge>
                      <span className="text-[10.5px] uppercase tracking-[0.12em] text-muted">{stream.provider}</span>
                    </div>
                    <p className="text-[11.5px] text-muted">
                      {stream.scheduledStart ? formatInTimezone(stream.scheduledStart) : "No start time"}
                      {stream.scheduledEnd ? ` → ${formatInTimezone(stream.scheduledEnd)}` : ""}
                    </p>
                    <StreamStateForm id={stream.id} isPublished={stream.isPublished} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <Notice tone="info">
        Only https links on YouTube, Facebook or Vimeo are accepted, and a stream cannot be taken live
        without a link. The church has not supplied an official media channel list yet, so nothing is
        published automatically.
      </Notice>
    </div>
  );
}
