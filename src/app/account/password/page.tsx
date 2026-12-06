import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/forms/auth-forms";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth/session";
import { LogoMark } from "@/components/brand/logo";
import Link from "next/link";

export const metadata: Metadata = { title: "Change Password", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function PasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ first?: string }>;
}) {
  const params = await searchParams;
  // Deliberately not requireActor(): that guard redirects accounts with a
  // pending password change here, which would loop. This page needs the actor
  // without the password-change gate.
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Faccount%2Fpassword");

  return (
    <div className="min-h-svh bg-canvas px-5 py-12">
      <div className="mx-auto max-w-md">
        <Link href="/portal" className="mb-8 inline-flex items-center gap-2.5">
          <LogoMark size={30} className="text-fg" />
          <span className="font-display text-[14px] text-fg">Overcomers Embassy</span>
        </Link>
        <div className="card p-6 sm:p-8">
          <ChangePasswordForm firstTime={params.first === "1"} />
        </div>
      </div>
    </div>
  );
}
