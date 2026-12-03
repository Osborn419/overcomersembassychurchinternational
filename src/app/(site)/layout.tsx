import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";
import { PwaRegister } from "@/components/site/pwa-register";
import { getActor } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/rbac";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor().catch(() => null);

  return (
    <>
      <SiteHeader
        viewer={
          actor
            ? { name: actor.fullName, role: actor.role, isAdmin: isAdminRole(actor.role) }
            : null
        }
      />
      <main id="main">{children}</main>
      <SiteFooter />
      <PwaRegister />
    </>
  );
}
