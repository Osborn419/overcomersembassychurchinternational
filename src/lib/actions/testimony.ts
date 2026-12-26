"use server";

/**
 * Public testimony submission.
 *
 * Deliberately minimal in what it accepts and what it reveals. A submitted
 * testimony is stored as `submitted`, never published, and published only after a
 * pastoral review plus the author's explicit consent (`consent_public`). The
 * response never echoes the text back, so a page cannot accidentally cache it.
 */
import { q } from "@/lib/db";
import { ensureMigrated } from "@/lib/db/migrate";
import { requestContext } from "@/lib/auth/session";
import { rateLimit } from "@/lib/ratelimit";
import { recordActivity } from "@/lib/audit";
import { actionErrorMessage } from "@/lib/auth/guards";
import { validateSubmission } from "@/lib/ops/testimonies";

export interface TestimonyState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
}

export async function submitTestimony(
  _prev: TestimonyState | null,
  formData: FormData,
): Promise<TestimonyState> {
  try {
    await ensureMigrated();
    const { ipHash } = await requestContext();
    if (!rateLimit(`testimony:${ipHash ?? "unknown"}`, 3, 60 * 60).allowed) {
      return { ok: false, message: "You have sent a testimony already. Please try again later." };
    }

    // A field that real people never fill in; bots usually do.
    if (String(formData.get("website") ?? "").trim()) {
      return { ok: true, message: "Thank you. Your testimony has been passed to the pastoral team." };
    }

    const authorName = String(formData.get("authorName") ?? "").trim();
    const body = String(formData.get("body") ?? "").trim();
    const consentPublic = formData.get("consentPublic") === "on";
    const consentContact = formData.get("consentContact") === "on";
    const email = String(formData.get("email") ?? "").trim() || null;

    const fieldErrors = validateSubmission({ authorName, body, consentPublic });
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    const rows = await q<{ id: string }>(
      `INSERT INTO testimonies (author_name, body, consent_public, consent_contact, status)
       VALUES ($1, $2, $3, $4, 'submitted') RETURNING id`,
      [authorName, body, consentPublic, consentContact],
    );
    // The log records that a testimony arrived, never its text or the author's email.
    await recordActivity(null, {
      action: "testimony.submitted",
      entityType: "testimony",
      entityId: rows[0]?.id,
      summary: "Testimony submitted for pastoral review",
    });

    return {
      ok: true,
      message:
        "Thank you. The pastoral team will read this. If you agreed to public sharing and they approve it, it may appear on this page — you will not be contacted unless you asked to be.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
