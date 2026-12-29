import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";
import { AssistantLazy } from "@/components/site/assistant/assistant-lazy";
import { isPublicAssistantEnabled } from "@/lib/assistant/feature";
import { PwaRegister } from "@/components/site/pwa-register";
import { PreviewNotice } from "@/components/site/preview-notice";
import { PreviewBarMetrics } from "@/components/site/preview-bar-metrics";
import { AnnouncementModal } from "@/components/site/announcement-modal";
import { getActor } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/rbac";
import { getAnnouncements } from "@/lib/content";

/**
 * Every public page renders per request. They read live church content from the
 * database and the header reflects the signed-in visitor, so nothing here may be
 * frozen at build time. This also means `next build` never touches the database:
 * with the content layer refusing to migrate during a build, prerendering would
 * otherwise fail. /admin and /portal already declare the same.
 */
export const dynamic = "force-dynamic";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor().catch(() => null);
  /**
   * The published announcements for the pop-up. Read once here so every public
   * page offers the newest one a visitor has not yet dismissed — not only the
   * homepage — while the publication and expiry rules stay exactly as
   * `getAnnouncements` defines them.
   *
   * A read failure must never take a public page down, so it degrades to "no
   * announcements" exactly as the homepage's own read does.
   */
  const announcements = await getAnnouncements(5).catch(() => []);

  return (
      <div>
        {/* Measures the notice and publishes its real height, so the fixed header
            sits exactly beneath it at every width. */}
        <PreviewBarMetrics />
        <PreviewNotice />
      <SiteHeader
        viewer={
          actor
            ? { name: actor.fullName, role: actor.role, isAdmin: isAdminRole(actor.role) }
            : null
        }
      />
      <main id="main">{children}</main>
      <SiteFooter />
      {isPublicAssistantEnabled() ? <AssistantLazy /> : null}
      <PwaRegister />
      {/* Public pages only: /admin and /portal have their own layouts. */}
      <AnnouncementModal announcements={announcements} />
    </div>
  );
}
