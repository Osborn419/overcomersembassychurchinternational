import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";
import { issueSession } from "@/lib/auth/session";

/**
 * Development-only sign-in helper used by the team's automated checks and local QA.
 * It is hard-disabled unless NODE_ENV !== "production" AND ALLOW_DEV_SESSION=1,
 * and returns 404 otherwise so the route is invisible in production.
 */
export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production" || process.env.ALLOW_DEV_SESSION !== "1") {
    return NextResponse.json({ ok: false }, { status: 404 });
  }
  const email = new URL(request.url).searchParams.get("email");
  if (!email) return NextResponse.json({ ok: false, message: "email required" }, { status: 400 });

  const profile = await queryOne<{ id: string; status: string }>(
    "SELECT id, status FROM profiles WHERE email_normalised = lower($1)",
    [email],
  );
  if (!profile || profile.status !== "active") {
    return NextResponse.json({ ok: false, message: "no such active member" }, { status: 404 });
  }
  await issueSession(profile.id, true);
  return NextResponse.json({ ok: true, profileId: profile.id });
}
