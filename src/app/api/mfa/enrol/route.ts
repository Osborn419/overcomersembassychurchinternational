import { NextResponse } from "next/server";
import { beginMfaEnrolment, confirmMfaEnrolment } from "@/lib/actions/mfa";

export async function POST() {
  try {
    const data = await beginMfaEnrolment();
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ message: "Please sign in again." }, { status: 401 });
  }
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => ({}));
  const code = String(body.code ?? "");
  return NextResponse.json(await confirmMfaEnrolment(code));
}
