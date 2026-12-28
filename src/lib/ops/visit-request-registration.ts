/**
 * Staff-only handoff from a public visit request to the actual guest register.
 *
 * The caller supplies and commits the transaction. This module never creates a
 * profile, and an expected visit is never treated as attendance: the staff date
 * is the first-visit date for a new card, or a return visit for an existing one.
 */
import { q } from "@/lib/db";
import { getVisitRequest, visitorInputFromRequest, type VisitRequestStore } from "./visit-requests";
import {
  createVisit,
  createVisitorRecord,
  findDuplicateVisitor,
  validateVisitInput,
  validateVisitorInput,
  type VisitorStore,
} from "./visitors";
import { isIsoDate } from "./visitors-shared";

export type VisitRequestRegistrationStore = VisitRequestStore & VisitorStore;

export type VisitRequestRegistrationResult =
  | { ok: true; visitorId: string; alreadyLinked: boolean; returnVisitRecorded: boolean }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function registerVisitRequestRecord({
  requestId,
  actualFirstVisitOn,
  createdBy,
  today = new Date().toISOString().slice(0, 10),
  store,
}: {
  requestId: string;
  actualFirstVisitOn: string;
  createdBy: string;
  today?: string;
  store: VisitRequestRegistrationStore;
}): Promise<VisitRequestRegistrationResult> {
  if (!UUID.test(requestId)) return { ok: false, message: "Visit request not found." };

  // Serialize two staff submissions for the same request. The later caller sees
  // the link committed by the first instead of creating another guest card.
  const locked = await store.query<{ id: string }>(
    "SELECT id FROM visit_requests WHERE id = $1 FOR UPDATE",
    [requestId],
  );
  if (locked.length === 0) return { ok: false, message: "Visit request not found." };
  const request = await getVisitRequest(requestId, store);
  if (!request) return { ok: false, message: "Visit request not found." };
  if (request.visitorRecordId) {
    return { ok: true, visitorId: request.visitorRecordId, alreadyLinked: true, returnVisitRecorded: false };
  }

  const dateErrors = validateVisitInput({ visitedOn: actualFirstVisitOn });
  if (dateErrors.visitedOn) {
    return { ok: false, message: "Check the actual visit date.", fieldErrors: { actualFirstVisitOn: dateErrors.visitedOn } };
  }
  if (!isIsoDate(today) || actualFirstVisitOn > today) {
    return {
      ok: false,
      message: "Check the actual visit date.",
      fieldErrors: { actualFirstVisitOn: "The visit date cannot be in the future." },
    };
  }

  const input = visitorInputFromRequest(request, actualFirstVisitOn);
  const fieldErrors = validateVisitorInput(input);
  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      message: "Check the visitor’s contact details and consent before registering this visit.",
      fieldErrors,
    };
  }

  const duplicate = await findDuplicateVisitor(input, store);
  let visitorId: string;
  let returnVisitRecorded = false;
  if (duplicate) {
    if (actualFirstVisitOn < duplicate.firstVisitOn) {
      return {
        ok: false,
        message: `This matches an existing guest card whose first visit is ${duplicate.firstVisitOn}. Review that card before linking; nothing was changed.`,
      };
    }
    visitorId = duplicate.id;
    if (actualFirstVisitOn > duplicate.firstVisitOn) {
      const visit = await createVisit(
        {
          visitorId,
          visitedOn: actualFirstVisitOn,
          gathering: input.gathering,
          createdBy,
        },
        store,
      );
      if (!visit.created) {
        return { ok: false, message: "That return visit is already recorded. Nothing was changed." };
      }
      returnVisitRecorded = true;
    }
  } else {
    const saved = await createVisitorRecord({ ...input, createdBy }, store);
    if (!saved) return { ok: false, message: "The visitor could not be saved." };
    visitorId = saved.id;
  }

  const linked = await store.query<{ id: string }>(
    `UPDATE visit_requests
        SET status = 'registered', visitor_record_id = $2
      WHERE id = $1 AND visitor_record_id IS NULL
      RETURNING id`,
    [requestId, visitorId],
  );
  if (linked.length !== 1) {
    throw new Error("The visit request changed while it was being registered; the transaction was rolled back.");
  }
  return { ok: true, visitorId, alreadyLinked: false, returnVisitRecorded };
}

export const liveVisitRequestRegistrationStore: VisitRequestRegistrationStore = {
  query: (sql, params) => q(sql, params),
};
