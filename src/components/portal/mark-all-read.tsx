"use client";

import { useTransition } from "react";
import { markAllNotificationsRead } from "@/lib/actions/portal";

export function MarkAllRead() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => void markAllNotificationsRead())}
      className="btn btn-outline btn-sm"
    >
      {pending ? "Marking…" : "Mark all as read"}
    </button>
  );
}
