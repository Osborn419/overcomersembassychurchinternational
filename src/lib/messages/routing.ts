/**
 * Where a contact message is routed inside the church.
 *
 * Decision **X16 is proposed but not confirmed**: general enquiries to the
 * official church office, finance questions to authorised finance staff,
 * confidential pastoral material under a restricted route. Until those
 * addresses are confirmed in writing, every category goes to the **one**
 * published church address — and no personal address is ever written into the
 * code. When the church confirms named recipients, this file is the only place
 * that changes.
 *
 * Routing is deliberately conservative: a category with no confirmed recipient
 * goes to the office rather than nowhere, because a message the office reads is
 * better than a message no one reads.
 */
import { CHURCH } from "@/lib/church";
import type { MessageCategory } from "./types";

export interface RoutingTarget {
  recipient: string;
  /** Shown in the inbox so an administrator knows why it went where it went. */
  reason: string;
}

const OFFICE = CHURCH.contact.email;

/**
 * Recipients for the church's notification copy of a message.
 *
 * `giving` is included because a giving question must still reach a person, but
 * it is marked as awaiting the finance routing decision so nobody mistakes its
 * arrival in the office inbox for the approved finance route.
 */
export function recipientsForCategory(category: MessageCategory | string): RoutingTarget[] {
  if (category === "giving") {
    return [
      {
        recipient: OFFICE,
        reason: "Church office — finance routing awaits decision X16, so giving questions go to the office for now.",
      },
    ];
  }
  return [{ recipient: OFFICE, reason: "Church office — the published church address." }];
}

/** The address the church office reads; used in the UI and in receipts. */
export const OFFICE_ADDRESS = OFFICE;
