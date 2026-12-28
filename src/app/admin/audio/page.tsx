import { requireAdmin } from "@/lib/auth/guards";
import { can } from "@/lib/rbac";
import { Badge } from "@/components/ui";
import {
  audioAssociationOptions,
  getAllAudioForAdmin,
  getAudioByIdForAdmin,
} from "@/lib/audio";
import { AudioRecordingForm, AudioPublishForm, DeleteAudioForm } from "@/components/admin/audio-forms";
import { AudioPlayerCard } from "@/components/audio/audio-player";

export const metadata = { title: "Audio library" };
export const dynamic = "force-dynamic";

export default async function AudioAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const actor = await requireAdmin("audio.manage");
  const params = await searchParams;
  const [recordings, options] = await Promise.all([
    getAllAudioForAdmin().catch(() => []),
    audioAssociationOptions().catch(() => ({ sermons: [], teachings: [], events: [] })),
  ]);
  const editing = params.edit ? await getAudioByIdForAdmin(params.edit).catch(() => null) : null;
  const canPublish = can(actor, "audio.publish");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Audio library</h1>
        <p className="mt-1 text-[13px] text-muted">
          Upload sermons, teachings and programme recordings, preview them, then publish them to the
          public audio library. Drafts stay private.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <section className="card overflow-hidden" aria-label="All recordings">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">All recordings ({recordings.length})</h2>
          </div>
          <ul className="divide-y divide-line">
            {recordings.map((recording) => (
              <li key={recording.id} className="px-5 py-3.5" data-testid="audio-admin-row" data-audio-slug={recording.slug}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[12.5px] font-semibold text-fg">{recording.title}</p>
                      <Badge tone={recording.isPublished ? "success" : "neutral"}>
                        {recording.isPublished ? "published" : "draft"}
                      </Badge>
                      {!recording.audioAssetId && <Badge tone="warn">no audio file</Badge>}
                    </div>
                    <p className="mt-1 text-[11px] text-muted">
                      {[recording.speaker, recording.recordedOn, recording.category,
                        recording.association ? `${recording.association.type}: ${recording.association.title}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {recording.audioUrl && (
                      <div className="mt-3 max-w-xl"><AudioPlayerCard recording={recording} /></div>
                    )}
                  </div>
                  <a href={`/admin/audio?edit=${recording.id}`} className="shrink-0 text-[11.5px] font-semibold text-gold-deep hover:underline">
                    Edit
                  </a>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <AudioPublishForm recording={recording} canPublish={canPublish} />
                  {canPublish && <DeleteAudioForm id={recording.id} />}
                </div>
              </li>
            ))}
            {recordings.length === 0 && (
              <li className="px-5 py-8 text-center text-[12.5px] text-muted">
                No recordings yet. Upload the first one beside this list.
              </li>
            )}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">
            {editing ? `Edit ${editing.title}` : "Add a recording"}
          </h2>
          <div className="mt-4">
            <AudioRecordingForm
              key={editing?.id ?? "new"}
              recording={editing ?? undefined}
              options={options}
              canPublish={canPublish}
            />
          </div>
          {editing && (
            <a href="/admin/audio" className="mt-3 inline-block text-[11.5px] text-muted hover:text-fg">
              Cancel edit / add a new recording
            </a>
          )}
        </section>
      </div>
    </div>
  );
}
