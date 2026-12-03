import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/auth-forms";
import { getActor } from "@/lib/auth/session";
import { Notice } from "@/components/ui";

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
