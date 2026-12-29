"use server";

import { revalidatePath } from "next/cache";
import { q, queryOne } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { saveProgrammeRecord } from "@/lib/admin/programmes";
import { canManageEventMedia } from "@/lib/media/guard";
import { recordActivity } from "@/lib/audit";
import { type PermissionKey, requirePermission } from "@/lib/rbac";
import {
  MEDIA_LIMITS,
  getAsset,
  replaceEventMedia,
  type EventMediaInput,
} from "@/lib/media/store";
import { canReadPrivatePrayer, normaliseVisibility } from "@/lib/prayer";

export interface AdminState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
}

async function guard(permission: PermissionKey) {
  const actor = await getActor();
  return requirePermission(actor, permission);
}

/* ------------------------------------------------------------- prayer care */

export async function respondToPrayer(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await guard("prayer.respond");
    const requestId = String(formData.get("requestId") ?? "");
    const note = String(formData.get("note") ?? "").trim() || null;
    const status = String(formData.get("status") ?? "open");
    if (!["open", "prayed", "closed"].includes(status)) {
      return { ok: false, message: "Unknown status." };
    }

    // A non-owner must not be able to answer — or even confirm the existence of
    // — an especially-private request by posting its id directly.
    const target = await queryOne<{ visibility: string }>(
      "SELECT visibility FROM prayer_requests WHERE id = $1",
      [requestId],
    );
    if (!target) return { ok: false, message: "Prayer request not found." };
    if (normaliseVisibility(target.visibility) === "head_pastor" && !canReadPrivatePrayer(actor)) {
      return { ok: false, message: "Prayer request not found." };
    }

    await q(
      `UPDATE prayer_requests SET pastoral_note = $2, status = $3, assigned_to = $4, updated_at = now()
        WHERE id = $1`,
      [requestId, note, status, actor.id],
    );
    await recordActivity(actor, {
      action: "prayer.respond",
      entityType: "prayer_request",
      entityId: requestId,
      // Deliberately no request content in the log.
      summary: `Prayer request marked ${status}`,
    });
    revalidatePath("/admin/prayer");
    return { ok: true, message: "Saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* ------------------------------------------------------------ announcements */

export async function saveAnnouncement(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await guard("announcements.manage");
    const id = String(formData.get("id") ?? "") || null;
    const title = String(formData.get("title") ?? "").trim();
    const body = String(formData.get("body") ?? "").trim();
    const importance = String(formData.get("importance") ?? "normal");
    const category = String(formData.get("category") ?? "general");
    const audience = category !== "recognition" && formData.get("audience") === "public"
      ? "public"
      : "members";
    const publish = formData.get("publish") === "on";

    if (title.length < 4) return { ok: false, fieldErrors: { title: "Give the announcement a title." } };
    if (body.length < 10) return { ok: false, fieldErrors: { body: "Write the announcement body." } };

    if (id) {
      /*
       * Bump the revision on every save. The public pop-up remembers dismissals
       * per announcement *and* per revision, so an edited announcement is shown
       * again as an updated announcement while an unchanged one stays dismissed.
       * See migration 017_announcement_revision and
       * src/lib/announcements/popup-dismissal.ts.
       */
      await q(
        `UPDATE announcements SET title = $2, body = $3, importance = $4, category = $5,
                audience = $6, is_published = $7, revision = revision + 1 WHERE id = $1`,
        [id, title, body, importance, category, audience, publish],
      );
      await recordActivity(actor, {
        action: "announcement.update",
        entityType: "announcement",
        entityId: id,
        summary: `Updated announcement “${title}”`,
      });
    } else {
      const rows = await q<{ id: string }>(
        `INSERT INTO announcements (title, body, importance, category, audience, is_published, publish_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, now(), $7) RETURNING id`,
        [title, body, importance, category, audience, publish, actor.id],
      );
      await recordActivity(actor, {
        action: "announcement.create",
        entityType: "announcement",
        entityId: rows[0]?.id,
        summary: `Created announcement “${title}”`,
      });
    }
    revalidatePath("/admin/announcements");
    revalidatePath("/");
    revalidatePath("/portal/announcements");
    return { ok: true, message: publish ? "Announcement published." : "Announcement saved as draft." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function deleteAnnouncement(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await guard("announcements.manage");
    const id = String(formData.get("id") ?? "");
    const row = await queryOne<{ title: string }>("SELECT title FROM announcements WHERE id = $1", [id]);
    if (!row) return { ok: false, message: "Not found." };
    await q("DELETE FROM announcements WHERE id = $1", [id]);
    await recordActivity(actor, {
      action: "announcement.delete",
      entityType: "announcement",
      entityId: id,
      summary: `Deleted announcement “${row.title}”`,
    });
    revalidatePath("/admin/announcements");
    revalidatePath("/");
    return { ok: true, message: "Announcement deleted." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* -------------------------------------------------------------- branches */

export async function saveBranch(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await guard("branches.manage");
    const id = String(formData.get("id") ?? "") || null;
    const name = String(formData.get("name") ?? "").trim();
    const city = String(formData.get("city") ?? "").trim() || null;
    const region = String(formData.get("region") ?? "").trim() || null;
    const country = String(formData.get("country") ?? "Ghana").trim() || "Ghana";
    const addressLine = String(formData.get("addressLine") ?? "").trim() || null;
    const latitudeRaw = String(formData.get("latitude") ?? "").trim();
    const longitudeRaw = String(formData.get("longitude") ?? "").trim();
    const phone = String(formData.get("phone") ?? "").trim() || null;
    const email = String(formData.get("email") ?? "").trim() || null;
    const publish = formData.get("publish") === "on";
    const contentStatus = String(formData.get("contentStatus") ?? "placeholder");

    if (name.length < 3) return { ok: false, fieldErrors: { name: "Enter the branch name." } };

    const latitude = latitudeRaw ? Number(latitudeRaw) : null;
    const longitude = longitudeRaw ? Number(longitudeRaw) : null;
    if (latitude != null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
      return { ok: false, fieldErrors: { latitude: "Latitude must be between -90 and 90." } };
    }
    if (longitude != null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      return { ok: false, fieldErrors: { longitude: "Longitude must be between -180 and 180." } };
    }
    if ((latitude == null) !== (longitude == null)) {
      return { ok: false, fieldErrors: { latitude: "Provide both latitude and longitude, or neither." } };
    }
    if (contentStatus === "verified" && (latitude == null || !addressLine)) {
      return {
        ok: false,
        message:
          "A branch can only be marked verified once its address and GPS coordinates are supplied.",
      };
    }

    if (id) {
      await q(
        `UPDATE branches SET name = $2, city = $3, region = $4, country = $5, address_line = $6,
                latitude = $7, longitude = $8, phone = $9, email = $10, is_published = $11,
                content_status = $12, updated_at = now()
          WHERE id = $1`,
        [id, name, city, region, country, addressLine, latitude, longitude, phone, email, publish, contentStatus],
      );
      await recordActivity(actor, {
        action: "branch.update",
        entityType: "branch",
        entityId: id,
        summary: `Updated branch “${name}” (${contentStatus})`,
      });
    } else {
      const slug = name.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60);
      const rows = await q<{ id: string }>(
        `INSERT INTO branches (slug, name, city, region, country, address_line, latitude, longitude,
                               phone, email, is_published, content_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [slug, name, city, region, country, addressLine, latitude, longitude, phone, email, publish, contentStatus],
      );
      await recordActivity(actor, {
        action: "branch.create",
        entityType: "branch",
        entityId: rows[0]?.id,
        summary: `Created branch “${name}”`,
      });
    }
    revalidatePath("/admin/branches");
    revalidatePath("/branches");
    return { ok: true, message: "Branch saved." };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

function errorMessage(error: unknown): string {
  const message = actionErrorMessage(error);
  return message;
}

/* ----------------------------------------------------------------- events */

export async function saveEvent(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await guard("events.manage");
    const id = String(formData.get("id") ?? "") || null;
    const title = String(formData.get("title") ?? "").trim();
    const summary = String(formData.get("summary") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim() || null;
    const category = String(formData.get("category") ?? "service");
    const startsAt = String(formData.get("startsAt") ?? "").trim() || null;
    const endsAt = String(formData.get("endsAt") ?? "").trim() || null;
    const venue = String(formData.get("venue") ?? "").trim() || null;
    const requiresRegistration = formData.get("requiresRegistration") === "on";
    const capacityRaw = String(formData.get("capacity") ?? "").trim();
    const publish = formData.get("publish") === "on";
    const isFeatured = formData.get("isFeatured") === "on";
    const promotionHeadline = String(formData.get("promotionHeadline") ?? "").trim() || null;
    const promotionStartsAt = String(formData.get("promotionStartsAt") ?? "").trim() || null;
    const promotionEndsAt = String(formData.get("promotionEndsAt") ?? "").trim() || null;
    if (promotionStartsAt && promotionEndsAt && Date.parse(promotionEndsAt) <= Date.parse(promotionStartsAt)) {
      return { ok: false, message: "The promotion end must be after its start." };
    }
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      return { ok: false, message: "The programme end must be after its start." };
    }

    if (title.length < 4) return { ok: false, fieldErrors: { title: "Give the event a title." } };
    if (summary.length < 10) return { ok: false, fieldErrors: { summary: "Add a short summary." } };
    const capacity = capacityRaw ? Number(capacityRaw) : null;
    if (capacity != null && (!Number.isInteger(capacity) || capacity < 1)) {
      return { ok: false, fieldErrors: { capacity: "Capacity must be a whole number." } };
    }
    if (publish && (!startsAt || !venue)) {
      return { ok: false, message: "Publish only once the date/time and venue are confirmed." };
    }

    /*
     * Media is read from the same form, so creating and editing behave alike.
     * Only a Super Administrator may change it, and the check is repeated here
     * rather than trusted from the disabled state of the controls: a hidden field
     * can be re-enabled by anyone with a console.
     */
    const posterAssetId = String(formData.get("posterAssetId") ?? "").trim() || null;
    const videoAssetId = String(formData.get("videoAssetId") ?? "").trim() || null;
    const rawPhotoIds = String(formData.get("photoAssetIds") ?? "").trim();
    const rawVideoUrl = String(formData.get("videoUrl") ?? "").trim() || null;

    let photoAssetIds: string[] = [];
    if (rawPhotoIds) {
      try {
        const parsed: unknown = JSON.parse(rawPhotoIds);
        if (!Array.isArray(parsed) || parsed.some((value) => typeof value !== "string")) {
          return { ok: false, message: "The photograph list could not be read. Please re-add them." };
        }
        photoAssetIds = parsed as string[];
      } catch {
        return { ok: false, message: "The photograph list could not be read. Please re-add them." };
      }
    }
    if (photoAssetIds.length > MEDIA_LIMITS.photosPerEvent) {
      return {
        ok: false,
        message: `An event can hold ${MEDIA_LIMITS.photosPerEvent} photographs.`,
      };
    }

    let videoUrl: string | null = null;
    if (rawVideoUrl) {
      let parsed: URL;
      try {
        parsed = new URL(rawVideoUrl);
      } catch {
        return { ok: false, fieldErrors: { videoUrl: "Enter a full video link, starting with https://" } };
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return { ok: false, message: "Video links must start with https:// or http://." };
      }
      videoUrl = parsed.toString();
    }

    /*
     * Programme media is its own permission (`event.media.manage`), held by the
     * Events Administrator and the Media Administrator — not "whoever is the Super
     * Admin". The check is repeated here, on the server, because the controls in
     * the editor can be re-enabled from a console.
     */
    const mediaAllowed = canManageEventMedia(actor);
    const wantsMedia =
      Boolean(posterAssetId) || Boolean(videoAssetId) || photoAssetIds.length > 0 || Boolean(videoUrl);
    if (wantsMedia && !mediaAllowed) {
      return {
        ok: false,
        message: "You do not have permission to add, replace or remove programme media.",
      };
    }

    /* Every referenced asset must exist and be the right kind. */
    for (const [assetId, kind, label] of [
      [posterAssetId, "image", "poster"],
      [videoAssetId, "video", "video"],
    ] as const) {
      if (!assetId) continue;
      const asset = await getAsset(assetId);
      if (!asset) return { ok: false, message: `The ${label} file is no longer stored. Please upload it again.` };
      if (asset.kind !== kind) {
        return { ok: false, message: `That file cannot be used as the event ${label}.` };
      }
    }
    for (const photoId of photoAssetIds) {
      const asset = await getAsset(photoId);
      if (!asset) return { ok: false, message: "A photograph is no longer stored. Please add it again." };
      if (asset.kind !== "image") return { ok: false, message: "Only images can be event photographs." };
    }

    const media: EventMediaInput = {
      posterAssetId,
      photoAssetIds,
      videoAssetId,
      videoUrl: videoAssetId ? null : videoUrl,
    };
    /*
     * `publish` is honoured only for the Super Admin; everyone else submits, and
     * the approval requirement lives in `saveProgrammeRecord` so that a direct
     * request cannot choose a different rule.
     */
    const submit = formData.get("submit") === "on";

    // The write itself lives in `src/lib/admin/programmes.ts`, so the same rules
    // can be exercised against a real database by
    // scripts/prove-programme-publishing.ts, without a browser session.
    const saved = await saveProgrammeRecord(actor, {
      id,
      title,
      summary,
      description,
      category,
      startsAt,
      endsAt,
      venue,
      requiresRegistration,
      capacity,
      publish,
      submit,
      isFeatured,
      promotionStartsAt,
      promotionEndsAt,
      promotionHeadline,
    });
    const eventId = saved.id;

    /*
     * Media is linked after the event exists. A save by someone without
     * `event.media.manage` leaves the stored media exactly as it was rather than
     * clearing it, so editing the venue cannot delete the banner, the photographs
     * or the video someone else prepared.
     */
    if (eventId && mediaAllowed) {
      await replaceEventMedia(eventId, media);
      await recordActivity(actor, {
        action: "event.media",
        entityType: "event",
        entityId: eventId,
        summary: `Programme media updated for “${title}”`,
      });
    }
    revalidatePath("/admin/events");
    revalidatePath("/admin/approvals");
    revalidatePath("/events");

    const message =
      saved.approvalStatus === "approved"
        ? "Programme saved and published."
        : saved.approvalStatus === "pending"
          ? "Programme saved and submitted. It stays off the public site until the Super Admin confirms it."
          : saved.approvalStatus === "rejected"
            ? "Programme saved. It was rejected earlier; save it again with “submit” to re-queue it."
            : "Programme saved as a draft. It is not public.";
    return { ok: true, message };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* ----------------------------------------------------------------- content */

export async function savePage(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await guard("content.manage");
    const slug = String(formData.get("slug") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const excerpt = String(formData.get("excerpt") ?? "").trim() || null;
    const body = String(formData.get("body") ?? "").trim();
    const contentStatus = String(formData.get("contentStatus") ?? "placeholder");

    if (!slug) return { ok: false, message: "Page not found." };
    if (title.length < 3) return { ok: false, fieldErrors: { title: "Add a title." } };

    const blocks = body
      .split(/\n{2,}/)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk) => {
        if (chunk.startsWith("## ")) return { type: "h2", text: chunk.slice(3) };
        if (chunk.startsWith("### ")) return { type: "h3", text: chunk.slice(4) };
        if (chunk.startsWith("> ")) return { type: "quote", text: chunk.replace(/^>\s?/gm, "") };
        if (chunk.startsWith("!note ")) return { type: "note", text: chunk.slice(6) };
        if (/^([-*])\s/m.test(chunk)) {
          return {
            type: "ul",
            items: chunk.split("\n").map((line) => line.replace(/^\s*([-*])\s+/, "").trim()).filter(Boolean),
          };
        }
        return { type: "p", text: chunk.replace(/\n/g, " ") };
      });

    await q(
      `UPDATE pages SET title = $2, excerpt = $3, body = $4::jsonb, content_status = $5,
              updated_by = $6, updated_at = now()
        WHERE slug = $1`,
      [slug, title, excerpt, JSON.stringify(blocks), contentStatus, actor.id],
    );
    await recordActivity(actor, {
      action: "page.update",
      entityType: "page",
      entityId: slug,
      summary: `Updated page “${title}” (${contentStatus})`,
    });
    revalidatePath(`/${slug}`);
    revalidatePath("/about");
    return { ok: true, message: "Page saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
