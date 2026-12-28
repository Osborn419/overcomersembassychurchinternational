import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/forms/auth-forms";
import { googleConfig } from "@/lib/auth/google";
import { getActor } from "@/lib/auth/session";
import { registrationsOpen } from "@/lib/env";
import { previewContentMode } from "@/lib/preview-mode";
import { Notice } from "@/components/ui";

export const metadata: Metadata = {
  title: "Create Your Account",
  description: "Register as a member of Overcomers Embassy Church International.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const actor = await getActor().catch(() => null);
  if (actor) redirect("/portal");

  if (!registrationsOpen()) {
    /*
     * On a Preview deployment this is not "closed" in the church's sense — there
     * is simply no database to write a member to. Say which it is, so a reviewer
     * never reports the wrong thing to the church office.
     */
    if (previewContentMode()) {
      return (
        <Notice tone="warning" title="Registration is unavailable on this preview">
          This preview is not connected to the church&apos;s database, so no member account can
          be created here. The public pages show approved content read-only. Registration is
          available on the live site.
        </Notice>
      );
    }
    return (
      <Notice tone="warning" title="Registration is currently closed">
        Please contact the church office to be added as a member.
      </Notice>
    );
  }

  return <RegisterForm showGoogle={googleConfig().configured} />;
}
