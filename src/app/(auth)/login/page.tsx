import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/auth-forms";
import { getActor } from "@/lib/auth/session";
import { Notice } from "@/components/ui";
import { previewContentMode } from "@/lib/preview-mode";

export const metadata: Metadata = {
  title: "Member Sign In",
  description: "Sign in to the Overcomers Embassy members' portal.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; changed?: string }>;
}) {
  const params = await searchParams;
  const actor = await getActor().catch(() => null);
  if (actor) redirect(params.next?.startsWith("/") ? params.next : "/portal");

  /*
   * A Preview deployment has no database, so no credential can be checked and no
   * session can be created. Offering the form would produce a submit that always
   * fails; say why instead. Production is unaffected.
   */
  if (previewContentMode()) {
    return (
      <Notice tone="warning" title="Sign-in is unavailable on this preview">
        This preview is not connected to the church&apos;s database, so member sign-in and the
        portal are switched off here. The public pages show approved content read-only. Sign in
        on the live site to reach the members&apos; portal.
      </Notice>
    );
  }

  return (
    <div>
      {params.changed === "1" && (
        <div className="mb-5">
          <Notice tone="success">
            Your password has been updated. Please sign in with your new password.
          </Notice>
        </div>
      )}
      <LoginForm next={params.next?.startsWith("/") ? params.next : "/portal"} />
    </div>
  );
}
