import { requireAdmin } from "@/lib/auth/guards";
import { TeachingForm } from "@/components/admin/academy-forms";

export const metadata = { title: "New teaching" };
export const dynamic = "force-dynamic";

export default async function NewTeachingPage() {
  await requireAdmin("teachings.manage");
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl text-ink">New teaching</h1>
        <p className="mt-1 text-[13px] text-stone">
          Teachings are visible in the Academy as soon as you publish them.
        </p>
      </header>
      <section className="card p-5">
        <TeachingForm />
      </section>
    </div>
  );
}
