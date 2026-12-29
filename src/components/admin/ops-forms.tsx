"use client";

/**
 * Client forms for the church-operations screens.
 *
 * Big "record this" forms use the shared FormShell so they keep working without
 * JavaScript. Inline one-click controls (mark present, verify, publish) are small
 * forms that call a server action directly and report back inline.
 */
import { useActionState } from "react";
import { Field, Check, FormShell } from "@/components/forms/form-shell";
import { Notice } from "@/components/ui";
import {
  checkIn,
  correctAttendance,
  createAttendanceSession,
  recordGiving,
  recordVisitor,
  recordVisitorFollowUpOutcome,
  recordVisitorVisit,
  registerVisitRequest,
  scheduleVisitorFollowUp,
  assignVisitorFollowUp,
  removeAttendanceRecord,
  reviewTestimony,
  saveFaq,
  saveStream,
  setFaqStatus,
  setStreamState,
  updateVisitorFollowUp,
  verifyGiving,
  type OpsState,
} from "@/lib/actions/ops";
import { ATTENDANCE_KINDS, ATTENDANCE_STATUSES } from "@/lib/ops/catalogue";
import { FAQ_CATEGORIES } from "@/lib/ops/catalogue";
import { GIVING_CATEGORIES, PAYMENT_METHODS } from "@/lib/ops/catalogue";
import { FOLLOW_UP_STATUSES } from "@/lib/ops/catalogue";
import {
  CONTACT_PREFERENCES,
  FOLLOW_UP_CHANNELS,
  FOLLOW_UP_TASK_STATUSES,
  followUpState,
  type FollowUpOwner,
  type Visitor,
  type VisitorFollowUp,
} from "@/lib/ops/visitors-shared";
import { LIVE_STATES } from "@/lib/ops/catalogue";
import type { Stream } from "@/lib/ops/live";
import type { Faq } from "@/lib/ops/faq";

function InlineForm({
  action,
  children,
  submit,
  tone = "ghost",
}: {
  action: (state: OpsState | null, formData: FormData) => Promise<OpsState>;
  children?: React.ReactNode;
  submit: string;
  tone?: "ghost" | "primary" | "danger";
}) {
  const [state, formAction, pending] = useActionState<OpsState | null, FormData>(action, null);
  const className =
    tone === "primary" ? "btn btn-primary btn-sm" : tone === "danger" ? "btn btn-danger btn-sm" : "btn btn-ghost btn-sm";
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      {children}
      <button type="submit" className={className} disabled={pending}>
        {pending ? "Saving…" : submit}
      </button>
      {state && !state.ok && state.message && (
        <p role="status" className="w-full text-[11.5px] text-danger-fg">
          {state.message}
        </p>
      )}
      {state?.ok && <p role="status" className="text-[11.5px] text-ok-fg">✓</p>}
    </form>
  );
}

/* ------------------------------------------------------------- attendance */

export function OpenSessionForm() {
  return (
    <FormShell action={createAttendanceSession} submitLabel="Open register" pendingLabel="Opening…" resetOnSuccess>
      {(state) => (
        <>
          <Field label="Gathering" name="kind" type="select" options={ATTENDANCE_KINDS} required error={state.fieldErrors?.kind} />
          <Field
            label="Name"
            name="title"
            required
            placeholder="Sunday Morning Service"
            hint="Use the same name the church uses, e.g. “Sunday Morning Service”."
            error={state.fieldErrors?.title}
          />
          <Field label="Date" name="occursOn" type="date" required error={state.fieldErrors?.occursOn} />
          <Field label="Notes" name="notes" type="textarea" rows={2} error={state.fieldErrors?.notes} />
        </>
      )}
    </FormShell>
  );
}

export function CheckInForm({
  sessionId,
  members,
}: {
  sessionId: string;
  members: { id: string; name: string }[];
}) {
  return (
    <FormShell action={checkIn} submitLabel="Record attendance" pendingLabel="Recording…" resetOnSuccess>
      {(state) => (
        <>
          <input type="hidden" name="sessionId" value={sessionId} />
          <Field
            label="Member"
            name="profileId"
            type="select"
            options={[{ value: "", label: "— Guest (enter a name below) —" }, ...members.map((m) => ({ value: m.id, label: m.name }))]}
            hint="Only active member accounts are listed."
          />
          <Field label="Guest name" name="guestName" placeholder="First-time guest" error={state.fieldErrors?.guestName} />
          <Field label="Status" name="status" type="select" options={ATTENDANCE_STATUSES} defaultValue="present" />
          <Field label="Note" name="note" placeholder="Arrived after the sermon began" />
        </>
      )}
    </FormShell>
  );
}

export function CorrectAttendanceForm({ recordId, current }: { recordId: string; current: string }) {
  return (
    <InlineForm action={correctAttendance} submit="Correct">
      <input type="hidden" name="recordId" value={recordId} />
      <input type="hidden" name="status" value={current === "present" ? "absent" : "present"} />
      <input
        name="reason"
        required
        minLength={4}
        placeholder="Reason for the correction"
        className="field-input h-8 w-44 text-[12px]"
        aria-label="Reason for the correction"
      />
    </InlineForm>
  );
}

export function RemoveRecordForm({ recordId }: { recordId: string }) {
  return (
    <InlineForm action={removeAttendanceRecord} submit="Remove" tone="danger">
      <input type="hidden" name="recordId" value={recordId} />
    </InlineForm>
  );
}

/* ---------------------------------------------------------------- visitors */

export function VisitorForm({ today }: { today: string }) {
  return (
    <FormShell
      action={recordVisitor}
      submitLabel="Add visitor"
      pendingLabel="Saving…"
      resetOnSuccess
      footnote="Only record contact details the visitor gave you. Follow-up is offered, never assumed."
    >
      {(state) => (
        <>
          <Field label="Full name" name="fullName" required error={state.fieldErrors?.fullName} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" name="phone" type="tel" placeholder="+233 …" error={state.fieldErrors?.phone} />
            <Field label="Email" name="email" type="email" error={state.fieldErrors?.email} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="First visit"
              name="firstVisitOn"
              type="date"
              required
              defaultValue={today}
              error={state.fieldErrors?.firstVisitOn}
            />
            <Field label="Gathering attended" name="gathering" placeholder="Sunday Morning Service" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Invited by" name="invitedBy" placeholder="Member's name, if known" error={state.fieldErrors?.invitedBy} />
            <Field
              label="How did they hear about us?"
              name="heardAbout"
              placeholder="Friend, radio, Facebook…"
              error={state.fieldErrors?.heardAbout}
            />
          </div>
          <Field
            label="Preferred contact method"
            name="contactPreference"
            type="select"
            options={CONTACT_PREFERENCES}
            defaultValue="either"
            hint="What they asked for. Honoured when someone follows up."
            error={state.fieldErrors?.contactPreference}
          />
          <Check
            name="consentFollowUp"
            label="The visitor agreed to be contacted about their visit."
            hint="Leave unticked if they did not. A guest without consent keeps a record but is never scheduled for follow-up."
            error={state.fieldErrors?.consentFollowUp}
          />
        </>
      )}
    </FormShell>
  );
}

/** Record the actual visit before linking a public request to the guest register. */
export function RegisterVisitRequestForm({ requestId, today }: { requestId: string; today: string }) {
  return (
    <FormShell
      action={registerVisitRequest}
      submitLabel="Record visit & link request"
      pendingLabel="Linking…"
      resetOnSuccess
      footnote="This records an actual visit, not a member account. Follow-up remains limited to the visitor’s recorded consent."
    >
      {(state) => (
        <>
          <input type="hidden" name="requestId" value={requestId} />
          <Field
            label="Actual first visit"
            name="actualFirstVisitOn"
            type="date"
            required
            defaultValue={today}
            error={state.fieldErrors?.actualFirstVisitOn}
          />
        </>
      )}
    </FormShell>
  );
}

/** Log a return visit. The date cannot precede the first visit — the server checks too. */
export function VisitForm({ visitor, today }: { visitor: Visitor; today: string }) {
  return (
    <FormShell action={recordVisitorVisit} submitLabel="Log visit" pendingLabel="Saving…" resetOnSuccess>
      {(state) => (
        <>
          <input type="hidden" name="visitorId" value={visitor.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Visited on"
              name="visitedOn"
              type="date"
              required
              defaultValue={today}
              error={state.fieldErrors?.visitedOn}
            />
            <Field
              label="Gathering"
              name="gathering"
              defaultValue={visitor.gathering ?? ""}
              placeholder="Sunday Morning Service"
              error={state.fieldErrors?.gathering}
            />
          </div>
          <Field label="Note (optional)" name="note" type="textarea" rows={2} hint="Anything worth remembering about the visit." error={state.fieldErrors?.note} />
        </>
      )}
    </FormShell>
  );
}

/**
 * Schedule a follow-up. Not offered at all when the visitor did not consent —
 * the register may record the visit, but it is not a contact list.
 */
export function FollowUpScheduleForm({
  visitor,
  owners,
  today,
}: {
  visitor: Visitor;
  owners: FollowUpOwner[];
  today: string;
}) {
  if (!visitor.consentFollowUp) {
    return (
      <Notice tone="warning">
        No consent to follow-up is on record. Nothing can be scheduled until the visitor agrees — record
        that on their card first.
      </Notice>
    );
  }

  const defaultDue = new Date(`${today}T00:00:00Z`);
  defaultDue.setUTCDate(defaultDue.getUTCDate() + 3);

  return (
    <FormShell action={scheduleVisitorFollowUp} submitLabel="Schedule follow-up" pendingLabel="Saving…" resetOnSuccess>
      {(state) => (
        <>
          <input type="hidden" name="visitorId" value={visitor.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="How"
              name="channel"
              type="select"
              options={FOLLOW_UP_CHANNELS}
              defaultValue={visitor.contactPreference === "whatsapp" ? "whatsapp" : visitor.contactPreference === "email" ? "email" : "call"}
              error={state.fieldErrors?.channel}
            />
            <Field
              label="Due by"
              name="dueOn"
              type="date"
              defaultValue={defaultDue.toISOString().slice(0, 10)}
              hint="Overdue is worked out from this date."
              error={state.fieldErrors?.dueOn}
            />
          </div>
          <Field
            label="Responsible person"
            name="ownerId"
            type="select"
            options={[{ value: "", label: "Unassigned" }, ...owners.map((owner) => ({ value: owner.id, label: owner.name }))]}
            error={state.fieldErrors?.ownerId}
          />
          <Field
            label="Private note (optional)"
            name="note"
            type="textarea"
            rows={2}
            hint="Seen only by staff with the visitor permission. The visitor never sees this."
            error={state.fieldErrors?.note}
          />
        </>
      )}
    </FormShell>
  );
}

const FOLLOW_UP_TONE: Record<string, string> = {
  overdue: "text-danger",
  "due-today": "text-gold-deep",
  upcoming: "text-muted",
  undated: "text-muted",
  done: "text-success",
};

export function FollowUpStateLabel({ followUp, today }: { followUp: VisitorFollowUp; today: string }) {
  const state = followUpState(followUp, today);
  const label =
    state === "overdue"
      ? `Overdue — was due ${followUp.dueOn}`
      : state === "due-today"
        ? "Due today"
        : state === "upcoming"
          ? `Due ${followUp.dueOn}`
          : state === "done"
            ? "Completed"
            : "No date set";
  return <span className={`text-[11.5px] font-medium ${FOLLOW_UP_TONE[state]}`}>{label}</span>;
}

/** Record what happened on a scheduled follow-up. */
export function FollowUpOutcomeForm({ followUp }: { followUp: VisitorFollowUp }) {
  return (
    <FormShell action={recordVisitorFollowUpOutcome} submitLabel="Save outcome" pendingLabel="Saving…">
      {(state) => (
        <>
          <input type="hidden" name="followUpId" value={followUp.id} />
          <Field
            label="Status"
            name="status"
            type="select"
            options={FOLLOW_UP_TASK_STATUSES}
            defaultValue={followUp.status}
            error={state.fieldErrors?.status}
          />
          <Field
            label="What happened"
            name="outcome"
            type="textarea"
            rows={2}
            defaultValue={followUp.outcome ?? ""}
            hint="Required to mark it complete. Private to staff."
            error={state.fieldErrors?.outcome}
          />
        </>
      )}
    </FormShell>
  );
}

/** Move the follow-up to another worker. */
export function FollowUpAssignForm({
  followUp,
  owners,
}: {
  followUp: VisitorFollowUp;
  owners: FollowUpOwner[];
}) {
  return (
    <FormShell action={assignVisitorFollowUp} submitLabel="Reassign" pendingLabel="Saving…">
      {(state) => (
        <>
          <input type="hidden" name="followUpId" value={followUp.id} />
          <Field
            label="Responsible person"
            name="ownerId"
            type="select"
            options={[{ value: "", label: "Unassigned" }, ...owners.map((owner) => ({ value: owner.id, label: owner.name }))]}
            defaultValue={followUp.ownerId ?? ""}
            error={state.fieldErrors?.ownerId}
          />
          {!state.ok && state.message && <Notice tone="warning">{state.message}</Notice>}
        </>
      )}
    </FormShell>
  );
}

/** The overall relationship status and the private register note. */
export function FollowUpForm({ visitor }: { visitor: Visitor }) {
  return (
    <FormShell action={updateVisitorFollowUp} submitLabel="Save follow-up" pendingLabel="Saving…">
      {(state) => (
        <>
          <input type="hidden" name="id" value={visitor.id} />
          <Field
            label="Outcome"
            name="status"
            type="select"
            options={FOLLOW_UP_STATUSES}
            defaultValue={visitor.followUpStatus}
          />
          <Field label="Note" name="note" type="textarea" rows={2} defaultValue={visitor.followUpNote ?? ""} hint="What happened, and what is next." />
          <Check
            name="convert"
            label="Link this visitor to the member account that registered with their email."
            hint="Registration is the only way an account is created; this links the two records."
          />
          {!visitor.consentFollowUp && (
            <Notice tone="warning">
              No consent to follow-up is on record. The outcome can only be closed until the visitor agrees.
            </Notice>
          )}
        </>
      )}
    </FormShell>
  );
}

/* -------------------------------------------------------------------- live */

export function StreamForm({ stream }: { stream?: Stream }) {
  return (
    <FormShell action={saveStream} submitLabel={stream ? "Save stream" : "Add stream"} pendingLabel="Saving…">
      {(state) => (
        <>
          {stream && <input type="hidden" name="id" value={stream.id} />}
          <Field label="Title" name="title" required defaultValue={stream?.title} placeholder="Sunday Morning Service" error={state.fieldErrors?.title} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Starts"
              name="scheduledStart"
              type="datetime-local"
              defaultValue={stream?.scheduledStart?.slice(0, 16)}
              hint="Africa/Accra time."
              error={state.fieldErrors?.scheduledStart}
            />
            <Field
              label="Ends"
              name="scheduledEnd"
              type="datetime-local"
              defaultValue={stream?.scheduledEnd?.slice(0, 16)}
              hint="After this time the page stops saying “Live now”, even if the state was left on live."
              error={state.fieldErrors?.scheduledEnd}
            />
          </div>
          <Field label="Embed link" name="embedUrl" defaultValue={stream?.embedUrl ?? ""} placeholder="https://www.youtube.com/watch?v=…" error={state.fieldErrors?.embedUrl} />
          <Field label="Watch link" name="watchUrl" defaultValue={stream?.watchUrl ?? ""} hint="Where people go if the embed will not play." error={state.fieldErrors?.watchUrl} />
          <Field label="Recording link" name="recordingUrl" defaultValue={stream?.recordingUrl ?? ""} hint="Filled in after the service for the archive." error={state.fieldErrors?.recordingUrl} />
          <Field label="Poster image" name="posterUrl" defaultValue={stream?.posterUrl ?? ""} hint="Optional https image link." error={state.fieldErrors?.posterUrl} />
        </>
      )}
    </FormShell>
  );
}

export function StreamStateForm({ id, isPublished }: { id: string; isPublished: boolean }) {
  return (
    <InlineForm action={setStreamState} submit={isPublished ? "Update" : "Publish"}>
      <input type="hidden" name="id" value={id} />
      <select name="state" defaultValue="upcoming" className="field-input h-8 w-36 text-[12px]" aria-label="Live state">
        {LIVE_STATES.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {entry.label}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-[11.5px] text-muted">
        <input type="checkbox" name="publish" defaultChecked={isPublished} className="h-3.5 w-3.5" />
        Public
      </label>
    </InlineForm>
  );
}

/* --------------------------------------------------------------------- faq */

export function FaqForm({ faq }: { faq?: Faq }) {
  return (
    <FormShell
      action={saveFaq}
      submitLabel={faq ? "Save changes" : "Save answer"}
      pendingLabel="Saving…"
      resetOnSuccess={!faq}
      footnote={
        faq?.status === "published"
          ? "Saving changes returns this answer to draft. Publish it again after reviewing the updated wording."
          : faq
            ? "This answer stays in draft until an administrator publishes it."
            : "The answer stays in draft until an administrator publishes it."
      }
    >
      {(state) => (
        <>
          {faq && <input type="hidden" name="id" value={faq.id} />}
          <Field label="Question" name="question" required defaultValue={faq?.question} error={state.fieldErrors?.question} />
          <Field label="Answer" name="answer" type="textarea" rows={4} required defaultValue={faq?.answer} error={state.fieldErrors?.answer} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" name="category" type="select" options={FAQ_CATEGORIES} defaultValue={faq?.category ?? "general"} error={state.fieldErrors?.category} />
            <Field label="Order" name="sortOrder" type="number" defaultValue={faq?.sortOrder ?? 100} hint="Lower numbers appear first." error={state.fieldErrors?.sortOrder} />
          </div>
        </>
      )}
    </FormShell>
  );
}

export function FaqStatusForm({ id, status }: { id: string; status: string }) {
  const published = status === "published";
  return (
    <InlineForm action={setFaqStatus} submit={published ? "Unpublish" : "Publish"}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={published ? "draft" : "published"} />
    </InlineForm>
  );
}

/* -------------------------------------------------------------- testimonies */

export function TestimonyDecisionForm({ id }: { id: string }) {
  return (
    <div className="space-y-2">
      <InlineForm action={reviewTestimony} submit="Approve">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="approved" />
      </InlineForm>
      <InlineForm action={reviewTestimony} submit="Publish" tone="primary">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="published" />
      </InlineForm>
      <InlineForm action={reviewTestimony} submit="Keep private">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="private" />
      </InlineForm>
      <InlineForm action={reviewTestimony} submit="Decline" tone="danger">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="rejected" />
      </InlineForm>
    </div>
  );
}

/* ----------------------------------------------------------------- finance */

export function GivingForm({ today }: { today: string }) {
  return (
    <FormShell
      action={recordGiving}
      submitLabel="Record giving"
      pendingLabel="Recording…"
      resetOnSuccess
      footnote="This records money already received. It does not take a payment and it does not message the donor."
    >
      {(state) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount received (GHS)" name="amount" required placeholder="150.00" error={state.fieldErrors?.amount} />
            <Field label="Date received" name="paidOn" type="date" required defaultValue={today} error={state.fieldErrors?.paidOn} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Method" name="method" type="select" options={PAYMENT_METHODS} error={state.fieldErrors?.method} />
            <Field label="Category" name="category" type="select" options={GIVING_CATEGORIES} error={state.fieldErrors?.category} />
          </div>
          <Field
            label="Transaction reference"
            name="transactionRef"
            placeholder="MTN MoMo reference"
            hint="Required for Mobile Money: it is how the record is reconciled against the statement."
            error={state.fieldErrors?.transactionRef}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Donor name" name="donorName" error={state.fieldErrors?.donorName} />
            <Field label="Donor phone" name="donorPhone" type="tel" />
          </div>
          <Field label="Note" name="note" type="textarea" rows={2} />
        </>
      )}
    </FormShell>
  );
}

export function VerifyGivingForm({ id, status }: { id: string; status: string }) {
  const verified = status === "verified";
  return (
    <InlineForm action={verifyGiving} submit={verified ? "Un-verify" : "Verify"} tone={verified ? "ghost" : "primary"}>
      <input type="hidden" name="id" value={id} />
      {verified && <input type="hidden" name="unverify" value="on" />}
    </InlineForm>
  );
}
