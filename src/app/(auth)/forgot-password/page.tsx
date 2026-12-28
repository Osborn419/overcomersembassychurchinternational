import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ForgotPasswordForm } from "@/components/forms/recovery-forms";
import { getActor } from "@/lib/auth/session";
import { Notice } from "@/components/ui";
import { previewContentMode } from "@/lib/preview-mode";

export const metadata: Metadata = {
  title: "Reset Password",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  const actor = await getActor().catch(() => null);
  if (actor) redirect("/portal");

  if (previewContentMode()) {
    return (
      <Notice tone="warning" title="Password reset is unavailable on this preview">
        This preview is not connected to the church&apos;s database. Use the live site to reset a password.
      </Notice>
    );
  }
  return <ForgotPasswordForm />;
}
