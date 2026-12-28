/**
 * Client-safe vocabulary for the church operations screens.
 *
 * Deliberately free of any database or Node import: these constants are used by
 * the browser forms as well as by the server actions, and a client component that
 * imported them from a module which opens a database driver would drag `pg` into
 * the browser bundle (the build refuses it). Types and labels only — no queries.
 */

export const ATTENDANCE_KINDS = [
  { value: "service", label: "Weekly service" },
  { value: "programme", label: "Programme" },
  { value: "other", label: "Other gathering" },
] as const;

export type AttendanceKind = (typeof ATTENDANCE_KINDS)[number]["value"];

export const ATTENDANCE_STATUSES = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]["value"];

export const FOLLOW_UP_STATUSES = [
  { value: "new", label: "New — not contacted" },
  { value: "contacted", label: "Contacted" },
  { value: "visited_again", label: "Came again" },
  { value: "converted", label: "Now a member" },
  { value: "closed", label: "Closed" },
] as const;

export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number]["value"];

export const FAQ_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "visiting", label: "Visiting" },
  { value: "giving", label: "Giving" },
  { value: "academy", label: "Academy" },
  { value: "membership", label: "Membership" },
  { value: "media", label: "Media and sermons" },
] as const;

export const GIVING_CATEGORIES = [
  { value: "tithe", label: "Tithe" },
  { value: "offering", label: "Offering" },
  { value: "donation", label: "Donation" },
  { value: "seed", label: "Seed" },
  { value: "building", label: "Building fund" },
  { value: "welfare", label: "Welfare" },
  { value: "missions", label: "Missions" },
  { value: "other", label: "Other" },
] as const;

export type GivingCategory = (typeof GIVING_CATEGORIES)[number]["value"];

export const PAYMENT_METHODS = [
  { value: "momo", label: "Mobile Money (recorded by hand)" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "provider", label: "Online provider" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

export const LIVE_STATES = [
  { value: "upcoming", label: "Upcoming", blurb: "Scheduled; the page shows the start time." },
  { value: "live", label: "Live now", blurb: "Only while the scheduled window is open." },
  { value: "off_air", label: "Off air", blurb: "Not streaming; the page says so plainly." },
  { value: "recorded", label: "Recording available", blurb: "Watch after the service." },
] as const;

export type LiveState = (typeof LIVE_STATES)[number]["value"];
