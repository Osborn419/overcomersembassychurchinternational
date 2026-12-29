"use client";

/**
 * Administrator audio manager: upload/replace the recording and cover,
 * edit metadata and the sermon/teaching/programme link, preview drafts
 * (the media route allows `audio.manage` holders to preview unpublished
 * files), and publish/unpublish/delete with the separate `audio.publish`
 * permission enforced again on the server.
 */
import { useRef, useState } from "react";
import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { Field } from "@/components/forms/form-shell";
import { uploadInParts } from "@/components/admin/chunked-upload";
import {
  deleteAudioAction,
  saveAudio,
  setAudioPublishedAction,
} from "@/lib/actions/audio-admin";
import type { AdminState as AudioAdminState } from "@/lib/actions/admin-extras";
import type { AudioRecording } from "@/lib/audio";
import { AudioPlayerForUrl } from "@/components/audio/audio-player";

type Option = { id: string; title: string };

export function AudioRecordingForm({
  recording,
  options,
  canPublish,
}: {
  recording?: AudioRecording;
  options: { sermons: Option[]; teachings: Option[]; events: Option[] };
  canPublish: boolean;
}) {
  const [state, action, pending] = useActionState<AudioAdminState | null, FormData>(saveAudio, null);
  const [audioAsset, setAudioAsset] = useState<{ id: string; url: string } | null>(
    recording?.audioAssetId ? { id: recording.audioAssetId, url: recording.audioUrl ?? "" } : null,
  );
  const [coverAsset, setCoverAsset] = useState<{ id: string; url: string } | null>(
    recording?.coverAssetId ? { id: recording.coverAssetId, url: recording.coverUrl ?? "" } : null,
  );
  const [linkType, setLinkType] = useState(
    recording?.association?.type ?? "",
  );
  const [uploadState, setUploadState] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  async function onChosen(file: File | undefined, kind: "audio" | "image", label: string) {
    if (!file) return;
    setUploadError(null);
    setUploadState(`Uploading ${label}… 0%`);
    const result = await uploadInParts(file, kind, (percent) =>
      setUploadState(`Uploading ${label}… ${percent}%`),
    );
    setUploadState(null);
    if (!result.ok) {
      setUploadError(result.message);
      return;
    }
    if (kind === "audio") setAudioAsset({ id: result.asset.id, url: result.asset.url });
    else setCoverAsset({ id: result.asset.id, url: result.asset.url });
  }

  const linkOptions =
    linkType === "sermon" ? options.sermons
    : linkType === "teaching" ? options.teachings
    : linkType === "programme" ? options.events
    : [];

  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {uploadError && <Notice tone="error">{uploadError}</Notice>}
      {recording && <input type="hidden" name="id" value={recording.id} />}
      <input type="hidden" name="audioAssetId" value={audioAsset?.id ?? ""} />
      <input type="hidden" name="coverAssetId" value={coverAsset?.id ?? ""} />

      <Field label="Title" name="title" required defaultValue={recording?.title} error={state?.fieldErrors?.title} />
      <Field label="Description" name="description" type="textarea" rows={3} defaultValue={recording?.description ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Speaker" name="speaker" defaultValue={recording?.speaker ?? ""} />
        <Field
          label="Recording date"
          name="recordedOn"
          type="date"
          defaultValue={recording?.recordedOn ?? ""}
          error={state?.fieldErrors?.recordedOn}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Category"
          name="category"
          type="select"
          defaultValue={recording?.category ?? "sermon"}
          options={[
            { value: "sermon", label: "Sermon" },
            { value: "teaching", label: "Teaching" },
            { value: "programme", label: "Programme recording" },
            { value: "worship", label: "Worship" },
            { value: "other", label: "Other" },
          ]}
        />
        <Field
          label="Duration (seconds)"
          name="durationSeconds"
          type="number"
          min={0}
          defaultValue={recording?.durationSeconds ?? ""}
          hint="Optional — the player reads it from the file too."
          error={state?.fieldErrors?.durationSeconds}
        />
        <Field
          label="Library order"
          name="sortOrder"
          type="number"
          defaultValue={recording?.sortOrder ?? 100}
          hint="Lower appears first."
          error={state?.fieldErrors?.sortOrder}
        />
      </div>

      {/* Link — at most one, enforced on the server too. */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="audio-link-type" className="field-label">Linked to</label>
          <select
            id="audio-link-type"
            name="linkType"
            className="field-input"
            value={linkType}
            onChange={(event) => setLinkType(event.target.value)}
          >
            <option value="">No link</option>
            <option value="sermon">A sermon</option>
            <option value="teaching">A teaching</option>
            <option value="programme">A programme</option>
          </select>
        </div>
        {linkType && (
          <div>
            <label htmlFor="audio-link-id" className="field-label">Choose the {linkType}</label>
            <select
              id="audio-link-id"
              name="linkId"
              className="field-input"
              required
              defaultValue={recording?.association?.id ?? ""}
              key={linkType}
            >
              <option value="" disabled>Choose…</option>
              {linkOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.title}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Audio file */}
      <div className="rounded-[14px] border border-rule p-4">
        <p className="text-[12px] font-semibold text-fg">Audio recording</p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
          MP3, M4A, WAV or Ogg, up to 60 MB. Uploading a new file replaces the previous one when you save.
        </p>
        {audioAsset?.url && (
          <div className="mt-3" data-testid="audio-admin-preview">
            <AudioPlayerForUrl
              key={audioAsset.id}
              audioUrl={audioAsset.url}
              title={recording?.title ?? "Audio preview"}
              id={recording?.id ?? audioAsset.id}
              slug={recording?.slug ?? "audio-preview"}
              description={recording?.description ?? null}
              speaker={recording?.speaker ?? null}
              recordedOn={recording?.recordedOn ?? null}
              durationSeconds={recording?.durationSeconds ?? null}
              coverUrl={coverAsset?.url ?? recording?.coverUrl ?? null}
              audioAssetId={audioAsset.id}
              coverAssetId={coverAsset?.id ?? recording?.coverAssetId ?? null}
              category={recording?.category ?? "audio"}
            />
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            ref={audioInput}
            type="file"
            accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/wave,audio/ogg"
            className="sr-only"
            aria-label="Choose an audio file to upload"
            onChange={(event) => void onChosen(event.target.files?.[0], "audio", "recording")}
          />
          <button type="button" className="btn btn-outline btn-sm" onClick={() => audioInput.current?.click()}>
            {audioAsset ? "Replace recording" : "Upload recording"}
          </button>
          {audioAsset && (
            <button
              type="button"
              className="text-[11.5px] text-danger-fg hover:underline"
              onClick={() => setAudioAsset(null)}
            >
              Remove file
            </button>
          )}
          {uploadState && <span className="text-[11.5px] text-muted" role="status">{uploadState}</span>}
        </div>
      </div>

      {/* Cover image */}
      <div className="rounded-[14px] border border-rule p-4">
        <p className="text-[12px] font-semibold text-fg">Cover image (optional)</p>
        <div className="mt-3 flex items-start gap-4">
          {coverAsset?.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverAsset.url} alt="" className="h-20 w-20 rounded-[12px] border border-rule object-cover" />
          )}
          <div>
            <input
              ref={coverInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label="Choose a cover image to upload"
              onChange={(event) => void onChosen(event.target.files?.[0], "image", "cover image")}
            />
            <button type="button" className="btn btn-outline btn-sm" onClick={() => coverInput.current?.click()}>
              {coverAsset ? "Replace cover" : "Upload cover image"}
            </button>
            {coverAsset && (
              <button
                type="button"
                className="ml-2 text-[11.5px] text-danger-fg hover:underline"
                onClick={() => setCoverAsset(null)}
              >
                Remove cover
              </button>
            )}
          </div>
        </div>
      </div>

      <button type="submit" className="btn btn-primary" disabled={pending || Boolean(uploadState)}>
        {pending ? "Saving…" : recording ? "Save recording" : "Save recording as draft"}
      </button>
      <p className="text-[11.5px] leading-relaxed text-muted">
        {recording?.isPublished
          ? "This recording is published. Saving keeps it published with the new details."
          : canPublish
            ? "Saved recordings stay private until you publish them below."
            : "Saved recordings stay private. Publishing needs the audio.publish permission."}
      </p>
    </form>
  );
}

export function AudioPublishForm({
  recording,
  canPublish,
}: {
  recording: AudioRecording;
  canPublish: boolean;
}) {
  const [state, action, pending] = useActionState<AudioAdminState | null, FormData>(
    setAudioPublishedAction,
    null,
  );
  if (!canPublish) {
    return (
      <span className="text-[11px] text-muted">
        {recording.isPublished ? "Published" : "Draft — publishing needs audio.publish"}
      </span>
    );
  }
  return (
    <form action={action} className="inline-flex items-center gap-2">
      {state?.ok && <span className="text-[11px] text-ok-fg">{state.message}</span>}
      {state && !state.ok && state.message && <span className="text-[11px] text-danger-fg">{state.message}</span>}
      <input type="hidden" name="id" value={recording.id} />
      <label className="flex items-center gap-1.5 text-[11px] text-muted">
        <input
          type="checkbox"
          name="published"
          defaultChecked={recording.isPublished}
          aria-label={recording.isPublished ? "Published — uncheck to unpublish" : "Publish this recording"}
          className="h-4 w-4 rounded border-rule accent-[var(--t-accent)]"
        />
        {recording.isPublished ? "Published" : "Publish"}
      </label>
      <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
        {pending ? "Saving…" : recording.isPublished ? "Unpublish" : "Publish"}
      </button>
      {!recording.audioAssetId && (
        <span className="text-[11px] text-muted">Add the audio file before publishing.</span>
      )}
    </form>
  );
}

export function DeleteAudioForm({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<AudioAdminState | null, FormData>(deleteAudioAction, null);
  if (state?.ok) return <span className="text-[11px] text-ok-fg">Deleted</span>;
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="text-[11px] text-danger-fg hover:underline">
        Delete
      </button>
    );
  }
  return (
    <form action={action} className="inline-flex items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-[11px] font-semibold text-danger-fg" disabled={pending}>Confirm delete</button>
      <button type="button" onClick={() => setConfirming(false)} className="text-[11px] text-muted">Cancel</button>
    </form>
  );
}
