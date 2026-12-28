import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResetPasswordForm } from "@/components/forms/recovery-forms";
import { getActor } from "@/lib/auth/session";
import { Notice } from "@/components/ui";
import { previewContentMode } from "@/lib/preview-mode";

export const metadata: Metadata = {
  title: "Set New Password",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const actor = await getActor().catch(() => null);
  if (actor) redirect("/portal");

  if (previewContentMode()) {
    return (
      <Notice tone="warning" title="Password reset is unavailable on this preview">
        This preview is not connected to the church&apos;s database. Use the link from your email
        or the church office on the live site.
      </Notice>
    );
  }

  const { token } = await searchParams;
  if (!token) {
    return (
      <Notice tone="warning" title="This reset link is incomplete">
        The link you followed is missing its reset code. Request a new reset link, or contact the
        church office for help.
      </Notice>
    );
  }
  return <ResetPasswordForm token={token} />;
}
