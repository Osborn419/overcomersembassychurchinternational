import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { QuizForm } from "@/components/admin/academy-forms";

export const metadata = { title: "New quiz" };
export const dynamic = "force-dynamic";

export default async function NewQuizPage({
  searchParams,
}: {
  searchParams: Promise<{ teaching?: string }>;
}) {
  await requireAdmin("quizzes.manage");
  const params = await searchParams;
  const teachings = await q<{ id: string; title: string }>(
    "SELECT id, title FROM teachings ORDER BY title ASC",
  );

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl text-ink">New quiz</h1>
        <p className="mt-1 text-[13px] text-stone">
          Set the pass mark, time limit and attempt limit. Questions are added after the quiz exists.
        </p>
      </header>
      <section className="card p-5">
        <QuizForm
          teachings={teachings.map((teaching) => ({ value: teaching.id, label: teaching.title }))}
          quiz={
            params.teaching
              ? {
                  id: "",
                  teachingId: params.teaching,
                  title: "",
                  instructions: null,
                  passMark: 70,
                  timeLimit: 10,
                  maxAttempts: null,
                  shuffle: true,
                  isPublished: false,
                }
              : undefined
          }
        />
      </section>
    </div>
  );
}
