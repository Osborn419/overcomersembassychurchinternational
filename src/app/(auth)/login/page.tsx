import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/auth-forms";
import { GoogleMfaForm } from "@/components/forms/recovery-forms";
import { googleConfig } from "@/lib/auth/google";
import { cookies } from "next/headers";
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
  searchParams: Promise<{ next?: string; changed?: string; error?: string; mfa?: string }>;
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

  const google = googleConfig();
  const googleErrors: Record<string, string> = {
    google_unavailable: "Google sign-in is not available right now. Please use your email and password.",
    google_cancelled: "Google sign-in was cancelled or interrupted. You can try again, or use your password.",
    google_state: "That sign-in attempt expired or did not match this browser. Please try again.",
    google_token: "Google sign-in could not be verified. Please try again, or use your password.",
    google_refused: "That Google sign-in was refused for this account. Please use your password or contact the church office.",
    google_link: "An account with this email already exists. Sign in with your password below, then link Google from Account security.",
    google_mfa: "That verification step expired. Please sign in again.",
  };

  if (params.mfa === "google") {
    const pendingToken = (await cookies()).get("oeci_google_mfa")?.value ?? "";
    return (
      <div>
        {pendingToken ? (
          <GoogleMfaForm pendingToken={pendingToken} />
        ) : (
          <Notice tone="warning" title="This sign-in step has expired">
            Please start again — sign in with Google, then enter your authenticator code when asked.
          </Notice>
        )}
      </div>
    );
  }

  return (
    <div>
      {params.error && googleErrors[params.error] && (
        <div className="mb-5">
          <Notice tone="warning" title="Google sign-in">
            {googleErrors[params.error]}
          </Notice>
        </div>
      )}
      {params.changed === "1" && (
        <div className="mb-5">
          <Notice tone="success">
            Your password has been updated. Please sign in with your new password.
          </Notice>
        </div>
      )}
      <LoginForm next={params.next?.startsWith("/") ? params.next : "/portal"} showGoogle={google.configured} />
    </div>
  );
}
