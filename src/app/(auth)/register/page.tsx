import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/forms/auth-forms";
import { getActor } from "@/lib/auth/session";
import { registrationsOpen } from "@/lib/env";
import { Notice } from "@/components/ui";

export const metadata: Metadata = {
  title: "Create Your Account",
  description: "Register as a member of Overcomers Embassy Church International.",
};

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const actor = await getActor().catch(() => null);
  if (actor) redirect("/portal");

  if (!registrationsOpen()) {
    return (
      <Notice tone="warning" title="Registration is currently closed">
        Please contact the church office to be added as a member.
      </Notice>
    );
  }

  return <RegisterForm />;
}
