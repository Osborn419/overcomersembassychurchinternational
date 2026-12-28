"use client";

import { useActionState, useState } from "react";
import { Badge, Notice } from "@/components/ui";
import { Field, Check } from "@/components/forms/form-shell";
import { EventMediaManager, type MediaDraft } from "@/components/admin/event-media";
import {
  saveAnnouncement,
  deleteAnnouncement,
  saveBranch,
  saveEvent,
  savePage,
  type AdminState,
} from "@/lib/actions/admin-extras";

export function AnnouncementForm({
  announcement,
}: {
  announcement?: {
    id: string;
    title: string;
    body: string | null;
    importance: string;
    category: string;
    audience: string;
    isPublished: boolean;
  };
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(saveAnnouncement, null);
  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {announcement && <input type="hidden" name="id" value={announcement.id} />}
      <Field label="Title" name="title" required defaultValue={announcement?.title} error={state?.fieldErrors?.title} />
      <Field
        label="Message"
        name="body"
        type="textarea"
        rows={4}
        required
        defaultValue={announcement?.body ?? ""}
        error={state?.fieldErrors?.body}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Importance"
          name="importance"
          type="select"
          defaultValue={announcement?.importance ?? "normal"}
          options={[
            { value: "normal", label: "Normal" },
            { value: "high", label: "Important" },
          ]}
        />
        <Field
          label="Category"
          name="category"
          type="select"
          defaultValue={announcement?.category ?? "general"}
          options={[
            { value: "general", label: "General" },
            { value: "service", label: "Service" },
            { value: "recognition", label: "Recognition" },
            { value: "event", label: "Event" },
            { value: "academy", label: "Academy" },
            { value: "welcome", label: "Welcome" },
          ]}
        />
        <Field
          label="Audience"
          name="audience"
          type="select"
          defaultValue={announcement?.category === "recognition" ? "members" : announcement?.audience ?? "members"}
          hint="Recognition notices are always members only."
          options={[
            { value: "public", label: "Public website" },
            { value: "members", label: "Members only" },
          ]}
        />
      </div>
      <Check name="publish" label="Publish now" defaultChecked={announcement?.isPublished} />
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save announcement"}
      </button>
    </form>
  );
}

export function DeleteAnnouncementForm({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<AdminState | null, FormData>(deleteAnnouncement, null);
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
      <button type="submit" className="text-[11px] font-semibold text-danger-fg" disabled={pending}>
        Confirm
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="text-[11px] text-muted">
        Cancel
      </button>
    </form>
  );
}

export function BranchForm({
  branch,
}: {
  branch?: {
    id: string;
    name: string;
    city: string | null;
    region: string | null;
    country: string;
    addressLine: string | null;
    latitude: number | null;
    longitude: number | null;
    phone: string | null;
    email: string | null;
    isPublished: boolean;
    contentStatus: string;
  };
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(saveBranch, null);
  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {branch && <input type="hidden" name="id" value={branch.id} />}

      <Field label="Branch name" name="name" required defaultValue={branch?.name} error={state?.fieldErrors?.name} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="City" name="city" defaultValue={branch?.city ?? ""} />
        <Field label="Region" name="region" defaultValue={branch?.region ?? ""} />
        <Field label="Country" name="country" defaultValue={branch?.country ?? "Ghana"} />
      </div>
      <Field
        label="Street address"
        name="addressLine"
        defaultValue={branch?.addressLine ?? ""}
        hint="Leave blank until the church supplies the address — never invent one."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Latitude"
          name="latitude"
          defaultValue={branch?.latitude ?? ""}
          placeholder="e.g. 5.6037"
          error={state?.fieldErrors?.latitude}
          hint="Decimal degrees, e.g. 5.6037"
        />
        <Field
          label="Longitude"
          name="longitude"
          defaultValue={branch?.longitude ?? ""}
          placeholder="e.g. -0.1870"
          error={state?.fieldErrors?.longitude}
          hint="Decimal degrees, e.g. -0.1870"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" name="phone" type="tel" defaultValue={branch?.phone ?? ""} />
        <Field label="Email" name="email" type="email" defaultValue={branch?.email ?? ""} />
      </div>
      <Field
        label="Verification status"
        name="contentStatus"
        type="select"
        defaultValue={branch?.contentStatus ?? "placeholder"}
        options={[
          { value: "placeholder", label: "Not supplied (shown as an empty state)" },
          { value: "verified", label: "Verified by the church" },
        ]}
        hint="Verified requires an address and GPS coordinates."
      />
      <Check name="publish" label="Show this branch on the public site" defaultChecked={branch?.isPublished} />
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save branch"}
      </button>
    </form>
  );
}

export function EventForm({
  event,
}: {
  event?: {
    id: string;
    title: string;
    summary: string | null;
    description: string | null;
    category: string;
    startsAt: string | null;
    endsAt: string | null;
    venue: string | null;
    requiresRegistration: boolean;
    capacity: number | null;
    isPublished: boolean;
    media?: MediaDraft;
    canManageMedia?: boolean;
    /** Whether this actor may publish directly (Super Admin only). */
    canPublish?: boolean;
    approvalStatus?: string;
    submittedAt?: string | null;
    submittedByName?: string | null;
    reviewNote?: string | null;
    isFeatured?: boolean;
    promotionStartsAt?: string | null;
    promotionEndsAt?: string | null;
    promotionHeadline?: string | null;
  };
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(saveEvent, null);
  const canPublish = event?.canPublish ?? false;
  const toLocal = (value: string | null) =>
    value ? new Date(value).toISOString().slice(0, 16) : "";

  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {event && <input type="hidden" name="id" value={event.id} />}

      <Field label="Event title" name="title" required defaultValue={event?.title} error={state?.fieldErrors?.title} />
      <Field
        label="Summary"
        name="summary"
        type="textarea"
        rows={2}
        required
        defaultValue={event?.summary ?? ""}
        error={state?.fieldErrors?.summary}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Starts (Africa/Accra)"
          name="startsAt"
          type="datetime-local"
          defaultValue={toLocal(event?.startsAt ?? null)}
        />
        <Field
          label="Ends"
          name="endsAt"
          type="datetime-local"
          defaultValue={toLocal(event?.endsAt ?? null)}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Venue" name="venue" defaultValue={event?.venue ?? ""} />
        <Field
          label="Category"
          name="category"
          type="select"
          defaultValue={event?.category ?? "service"}
          options={[
            { value: "service", label: "Service" },
            { value: "programme", label: "Programme" },
            { value: "conference", label: "Conference" },
            { value: "outreach", label: "Outreach" },
            { value: "training", label: "Training" },
          ]}
        />
      </div>
      <Field label="Description" name="description" type="textarea" rows={4} defaultValue={event?.description ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Check name="requiresRegistration" label="Requires registration" defaultChecked={event?.requiresRegistration} />
        <Field
          label="Capacity"
          name="capacity"
          type="number"
          min={1}
          defaultValue={event?.capacity ?? ""}
          hint="Leave blank for no cap"
          error={state?.fieldErrors?.capacity}
        />
      </div>
      <fieldset className="space-y-3 rounded-[14px] border border-rule p-4">
        <legend className="px-1 text-[12px] font-semibold text-fg">Programme promotion</legend>
        <p className="text-[11.5px] leading-relaxed text-muted">
          Featured programmes lead the homepage promotion area and are badged on the events page.
          The poster artwork above is the promotional artwork. Leave the window empty to feature
          from publication until the programme passes.
        </p>
        <Check name="isFeatured" label="Feature this programme" defaultChecked={event?.isFeatured} />
        <Field
          label="Promotion headline"
          name="promotionHeadline"
          defaultValue={event?.promotionHeadline ?? ""}
          placeholder="e.g. Close the year with us — 31st Night Service."
          hint="Shown above the programme where it is promoted."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Promote from"
            name="promotionStartsAt"
            type="datetime-local"
            defaultValue={toLocal(event?.promotionStartsAt ?? null)}
          />
          <Field
            label="Promote until"
            name="promotionEndsAt"
            type="datetime-local"
            defaultValue={toLocal(event?.promotionEndsAt ?? null)}
          />
        </div>
      </fieldset>
      <EventMediaManager
        initial={event?.media ?? { poster: null, photos: [], video: null }}
        canManage={event?.canManageMedia ?? true}
      />
      {/*
        The control follows the permission, and the permission is enforced again on
        the server: an events administrator sees "submit", and the action refuses a
        crafted "publish" from the same account.
      */}
      {canPublish ? (
        <Check name="publish" label="Publish to the public site" defaultChecked={event?.isPublished} />
      ) : (
        <Check
          name="submit"
          label="Submit to the Super Admin for confirmation"
          defaultChecked={event?.approvalStatus === "pending"}
        />
      )}
      <p className="text-[11px] text-muted">
        {canPublish
          ? "Publishing requires a date/time and venue. You are publishing as the Super Admin, so it goes live immediately."
          : "A programme you submit is not public until the Super Admin confirms it. Changes to an approved programme are reviewed the same way."}
      </p>

      {event && <ApprovalNote event={event} canPublish={canPublish} />}

      <button type="submit" className="btn btn-primary" disabled={pending} data-testid="save-event">
        {pending ? "Saving…" : canPublish ? "Save & publish" : "Save & submit"}
      </button>
    </form>
  );
}

/**
 * What has happened to this programme so far, in the editor where the person who
 * prepared it will look. The wording is deliberately plain: what the public can
 * see, who is waiting to decide, and why something was rejected.
 */
function ApprovalNote({
  event,
  canPublish,
}: {
  event: {
    approvalStatus?: string;
    submittedAt?: string | null;
    submittedByName?: string | null;
    reviewNote?: string | null;
  };
  canPublish?: boolean;
}) {
  const status = event.approvalStatus ?? "draft";
  const tone =
    status === "approved" ? "success" : status === "rejected" ? "warn" : status === "pending" ? "pending" : "neutral";
  const text =
    status === "pending"
      ? `Submitted${event.submittedByName ? ` by ${event.submittedByName}` : ""} and waiting for the Super Admin to confirm it. It is not visible to the public.`
      : status === "rejected"
        ? `Rejected by the Super Admin${event.reviewNote ? `: “${event.reviewNote}”` : ""}. It is not public. Correct it and submit it again.`
        : status === "approved"
          ? canPublish
            ? "Approved and on the public site."
            : "Approved and on the public site. Any change you save will be reviewed by the Super Admin before it is public again."
          : "A draft. Nothing here is visible to the public.";
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rule bg-subtle px-3 py-2">
      <Badge tone={tone}>{status}</Badge>
      <p className="text-[11.5px] leading-relaxed text-fg-soft">{text}</p>
    </div>
  );
}

export function PageForm({
  page,
}: {
  page: {
    slug: string;
    title: string;
    excerpt: string | null;
    body: string;
    contentStatus: string;
  };
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(savePage, null);
  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      <input type="hidden" name="slug" value={page.slug} />
      <Field label="Title" name="title" required defaultValue={page.title} error={state?.fieldErrors?.title} />
      <Field label="Excerpt" name="excerpt" type="textarea" rows={2} defaultValue={page.excerpt ?? ""} />
      <Field
        label="Body"
        name="body"
        type="textarea"
        rows={18}
        defaultValue={page.body}
        hint="Blank line between blocks. ## heading · ### subheading · - list item · > quote · !note callout"
      />
      <Field
        label="Content status"
        name="contentStatus"
        type="select"
        defaultValue={page.contentStatus}
        options={[
          { value: "verified", label: "Verified by the church" },
          { value: "placeholder", label: "Working draft (clearly marked)" },
        ]}
      />
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save page"}
      </button>
    </form>
  );
}
