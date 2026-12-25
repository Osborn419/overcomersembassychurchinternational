import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";
import { AssistantWidget } from "@/components/site/assistant/assistant-widget";
import { isPublicAssistantEnabled } from "@/lib/assistant/feature";
import { PwaRegister } from "@/components/site/pwa-register";
import { PreviewNotice } from "@/components/site/preview-notice";
import { PreviewBarMetrics } from "@/components/site/preview-bar-metrics";
import { getActor } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/rbac";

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
      {isPublicAssistantEnabled() ? <AssistantWidget /> : null}
      <PwaRegister />
    </div>
  );
}
