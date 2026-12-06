import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";
import { issueSession } from "@/lib/auth/session";

/**
 * Development-only sign-in helper used by the team's automated checks and local QA.
 *
 * Both conditions are required, and they are deliberately positive rather than
 * negated: NODE_ENV must be exactly "development" (not merely "not production")
 * and ALLOW_DEV_SESSION must be "1". That closes staging, preview, test, and the
 * case where NODE_ENV is unset entirely.
 *
 * The flag is no longer shipped in the tracked `.env.development`; a developer who
 * needs this route enables it locally in the git-ignored `.env.development.local`.
 * Returns 404 when either condition is absent, so the route stays invisible.
 */
export async function GET(request: Request) {
  const devSessionEnabled =
    process.env.NODE_ENV === "development" &&
    process.env.ALLOW_DEV_SESSION === "1";
  if (!devSessionEnabled) {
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
