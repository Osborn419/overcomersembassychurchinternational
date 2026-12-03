import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/forms/auth-forms";
import { requireActor } from "@/lib/auth/guards";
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
  await requireActor("/account/password");

  return (
    <div className="min-h-svh bg-parchment px-5 py-12">
      <div className="mx-auto max-w-md">
        <Link href="/portal" className="mb-8 inline-flex items-center gap-2.5">
          <LogoMark size={30} tone="dark" />
          <span className="font-display text-[14px] text-ink">Overcomers Embassy</span>
        </Link>
        <div className="card p-6 sm:p-8">
          <ChangePasswordForm firstTime={params.first === "1"} />
        </div>
      </div>
    </div>
  );
}
