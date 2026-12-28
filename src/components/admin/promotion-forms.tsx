"use client";

import { useActionState, useRef, useState } from "react";
import { Badge, Notice } from "@/components/ui";
import { Field } from "@/components/forms/form-shell";
import { uploadInParts } from "@/components/admin/chunked-upload";
import { MEDIA_ACCEPT, MEDIA_LIMITS } from "@/lib/media/limits";
import {
  PROMOTION_SLOT_LABELS,
  PROMOTION_SLOTS,
  type PromotionCampaign,
  type PromotionSlot,
} from "@/lib/promotions/model";
import type { AdminState } from "@/lib/actions/admin-extras";
import {
  archivePromotionAction,
  approvePromotionAction,
  rejectPromotionAction,
  savePromotionAction,
} from "@/lib/actions/admin-promotions";

function localInput(value: string | null): string {
  return value ? new Date(value).toISOString().slice(0, 16) : "";
}

export function PromotionForm({
  campaign,
  canApprove,
}: {
  campaign?: PromotionCampaign;
  canApprove: boolean;
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(savePromotionAction, null);
  const [media, setMedia] = useState<{ id: string; url: string } | null>(
    campaign?.mediaAssetId && campaign.mediaUrl
      ? { id: campaign.mediaAssetId, url: campaign.mediaUrl }
      : null,
  );
  const [uploading, setUploading] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selected = new Set(campaign?.placements.map((placement) => placement.slot) ?? []);

  async function chooseArtwork(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    setUploading(0);
    const result = await uploadInParts(file, "image", setUploading);
    setUploading(null);
    if (!result.ok) {
      setUploadError(result.message);
      return;
    }
    setMedia({ id: result.asset.id, url: result.asset.url });
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <form action={action} className="space-y-4" data-testid="promotion-editor">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {campaign && <input type="hidden" name="id" value={campaign.id} />}
      <input type="hidden" name="mediaAssetId" value={media?.id ?? ""} />

      <Field label="Campaign title" name="title" required defaultValue={campaign?.title ?? ""} />
      <Field
        label="Description"
        name="description"
        type="textarea"
        rows={3}
        defaultValue={campaign?.description ?? ""}
        hint="Public-facing copy, limited to 2,000 characters."
      />
      <Field
        label="Destination (same-site path or HTTPS)"
        name="destinationUrl"
        required
        defaultValue={campaign?.destinationUrl ?? ""}
        placeholder="/events/harvest-night or https://example.org/visit"
        hint="Link to the confirmed programme or page. External links must use HTTPS."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Promote from (Africa/Accra)"
          name="startsAt"
          type="datetime-local"
          defaultValue={localInput(campaign?.startsAt ?? null)}
          hint="Leave blank to start as soon as approved."
        />
        <Field
          label="Promote until (Africa/Accra)"
          name="endsAt"
          type="datetime-local"
          defaultValue={localInput(campaign?.endsAt ?? null)}
          hint="Leave blank for no expiry."
        />
      </div>

      <fieldset className="space-y-3 rounded-[14px] border border-rule p-4">
        <legend className="px-1 text-[12px] font-semibold text-fg">Campaign artwork</legend>
        <p className="text-[11px] leading-relaxed text-muted">
          Optional JPEG, PNG or WebP up to {MEDIA_LIMITS.image.label}. The existing chunked uploader
          validates the file bytes again on the server.
        </p>
        {media ? (
          <div className="flex flex-wrap items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={media.url} alt="Campaign artwork preview" className="h-28 w-36 rounded-[10px] border border-rule object-cover" />
            <button type="button" className="btn btn-outline btn-sm" onClick={() => fileInput.current?.click()}>
              Replace artwork
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setMedia(null)}>
              Remove from campaign
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="w-full rounded-[12px] border border-dashed border-rule bg-surface px-4 py-5 text-[12px] font-semibold text-fg"
            onClick={() => fileInput.current?.click()}
          >
            Upload campaign artwork
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept={MEDIA_ACCEPT.image}
          className="sr-only"
          aria-label="Choose campaign artwork"
          onChange={(event) => void chooseArtwork(event.target.files?.[0])}
        />
        {uploading !== null && <p role="status" className="text-[11px] text-muted">Uploading artwork — {uploading}%</p>}
        {uploadError && <p role="alert" className="text-[11.5px] text-danger-fg">{uploadError}</p>}
      </fieldset>

      <fieldset className="space-y-3 rounded-[14px] border border-rule p-4">
        <legend className="px-1 text-[12px] font-semibold text-fg">Placement slots</legend>
        <p className="text-[11px] leading-relaxed text-muted">
          Choose every fixed slot this campaign may occupy. Approved campaigns cannot overlap another
          approved campaign in the same slot and schedule.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {PROMOTION_SLOTS.map((slot: PromotionSlot) => (
            <label key={slot} className="flex items-center gap-2 text-[12px] text-fg-soft">
              <input
                type="checkbox"
                name="placements"
                value={slot}
                defaultChecked={selected.has(slot)}
                className="h-4 w-4 accent-[var(--t-accent)]"
              />
              {PROMOTION_SLOT_LABELS[slot]}
            </label>
          ))}
        </div>
      </fieldset>

      {campaign && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rule bg-subtle px-3 py-2">
          <Badge tone={campaign.state === "live" ? "success" : campaign.state === "pending" ? "pending" : campaign.state === "rejected" ? "warn" : "neutral"}>
            {campaign.state}
          </Badge>
          <span className="text-[11px] text-muted">
            {campaign.reviewNote ? `Review note: ${campaign.reviewNote}` : "Saving an approved campaign as an editor sends the change back for review."}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-outline" disabled={pending || uploading !== null}>
          Save draft
        </button>
        <button type="submit" name="submit" value="on" className="btn btn-primary" disabled={pending || uploading !== null}>
          {pending ? "Saving…" : "Submit for approval"}
        </button>
        {canApprove && (
          <button type="submit" name="publish" value="on" className="btn btn-primary" disabled={pending || uploading !== null}>
            Approve &amp; schedule
          </button>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-muted">
        Submission never publishes. Only the Super Admin can approve a campaign; its public visibility
        then follows the start and end times.
      </p>
    </form>
  );
}

export function PromotionApprovalControls({ campaign }: { campaign: PromotionCampaign }) {
  const [approveState, approve, approving] = useActionState<AdminState | null, FormData>(approvePromotionAction, null);
  const [rejectState, reject, rejecting] = useActionState<AdminState | null, FormData>(rejectPromotionAction, null);
  return (
    <div className="space-y-3" data-testid="promotion-approval-controls">
      {(approveState?.message || rejectState?.message) && (
        <Notice tone={approveState?.ok || rejectState?.ok ? "success" : "error"}>
          {approveState?.message ?? rejectState?.message}
        </Notice>
      )}
      <form action={approve} className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={campaign.id} />
        <button type="submit" className="btn btn-primary btn-sm" disabled={approving || rejecting}>
          {approving ? "Approving…" : "Approve & schedule"}
        </button>
      </form>
      <form action={reject} className="space-y-2">
        <input type="hidden" name="id" value={campaign.id} />
        <label className="block text-[11px] text-muted" htmlFor={`promotion-review-${campaign.id}`}>
          Review note (optional)
        </label>
        <textarea
          id={`promotion-review-${campaign.id}`}
          name="note"
          rows={2}
          className="field-input"
          placeholder="Tell the editor what needs to change."
        />
        <button type="submit" className="btn btn-outline btn-sm" disabled={approving || rejecting}>
          {rejecting ? "Rejecting…" : "Reject submission"}
        </button>
      </form>
    </div>
  );
}

export function ArchivePromotionButton({ campaign }: { campaign: PromotionCampaign }) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(archivePromotionAction, null);
  return (
    <form action={action} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={campaign.id} />
      <button type="submit" className="btn btn-outline btn-sm" disabled={pending || Boolean(campaign.archivedAt)}>
        {pending ? "Archiving…" : campaign.archivedAt ? "Archived" : "Archive"}
      </button>
      {state?.message && <span role="status" className="text-[11px] text-muted">{state.message}</span>}
    </form>
  );
}
