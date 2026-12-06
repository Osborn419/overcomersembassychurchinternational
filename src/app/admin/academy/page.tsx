import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { can } from "@/lib/rbac";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { Badge, ButtonLink, Notice } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";
import { PublishToggle } from "@/components/admin/academy-forms";

export const metadata = { title: "Teachings & quizzes" };
export const dynamic = "force-dynamic";

export default async function AcademyAdminPage() {
  const actor = await requireAdmin("teachings.manage");
  const canTeach = can(actor, "teachings.manage");
  const canQuiz = can(actor, "quizzes.manage");

  const teachings = readRows<{
    id: string;
    slug: string;
    title: string;
    series: string | null;
    level: string;
    is_published: boolean;
    updated_at: string;
    quiz_id: string | null;
    quiz_title: string | null;
    quiz_published: boolean | null;
    quiz_slug: string | null;
    question_count: number;
    attempt_count: number;
  }>(
    await q(
      `SELECT t.id, t.slug, t.title, t.series, t.level, t.is_published, t.updated_at,
              qz.id AS quiz_id, qz.title AS quiz_title, qz.is_published AS quiz_published,
              qz.slug AS quiz_slug,
              COALESCE((SELECT COUNT(*)::int FROM questions WHERE quiz_id = qz.id), 0) AS question_count,
              COALESCE((SELECT COUNT(*)::int FROM attempts a WHERE a.quiz_id = qz.id AND a.status = 'submitted'), 0) AS attempt_count
         FROM teachings t
         LEFT JOIN quizzes qz ON qz.teaching_id = t.id
        ORDER BY t.is_published ASC, t.updated_at DESC`,
    ),
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-fg">Teachings &amp; quizzes</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
            Publish teachings and build the assessments members take. Scores are always computed on
            the server from the answer key you set here.
          </p>
        </div>
        <div className="flex gap-2">
          {canTeach && (
            <ButtonLink href="/admin/academy/teachings/new" size="sm">
              New teaching
            </ButtonLink>
          )}
          {canQuiz && (
            <ButtonLink href="/admin/academy/quizzes/new" size="sm" variant="outline">
              New quiz
            </ButtonLink>
          )}
        </div>
      </header>

      {!canQuiz && (
        <Notice tone="info">
          You can manage teachings. Quiz authoring requires the Quiz Administrator role.
        </Notice>
      )}

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">
            Teachings ({teachings.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table min-w-[900px]">
            <thead>
              <tr>
                <th>Teaching</th>
                <th>Status</th>
                <th>Assessment</th>
                <th>Questions</th>
                <th>Attempts</th>
                <th>Updated</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {teachings.map((teaching) => (
                <tr key={teaching.id}>
                  <td>
                    <p className="font-medium text-fg">{teaching.title}</p>
                    <p className="text-[11px] text-muted">
                      {teaching.series ?? "No series"} · {teaching.level}
                    </p>
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <Badge tone={teaching.is_published ? "success" : "neutral"}>
                        {teaching.is_published ? "Published" : "Draft"}
                      </Badge>
                      {canTeach && (
                        <PublishToggle id={teaching.id} published={teaching.is_published} kind="teaching" />
                      )}
                    </div>
                  </td>
                  <td>
                    {teaching.quiz_id ? (
                      <div>
                        <p className="text-[12px] text-fg">{teaching.quiz_title}</p>
                        <Badge tone={teaching.quiz_published ? "success" : "neutral"}>
                          {teaching.quiz_published ? "live" : "draft"}
                        </Badge>
                      </div>
                    ) : (
                      <span className="text-[11.5px] text-muted">None</span>
                    )}
                  </td>
                  <td className="text-[12px] text-muted">{teaching.question_count}</td>
                  <td className="text-[12px] text-muted">{teaching.attempt_count}</td>
                  <td className="text-[11.5px] text-muted">{formatInTimezone(teaching.updated_at)}</td>
                  <td className="text-right">
                    <div className="flex flex-col items-end gap-1">
                      {canTeach && (
                        <Link
                          href={`/admin/academy/teachings/${teaching.id}`}
                          className="text-[11.5px] font-semibold text-gold-deep hover:underline"
                        >
                          Edit
                        </Link>
                      )}
                      {teaching.quiz_id && canQuiz && (
                        <Link
                          href={`/admin/academy/quizzes/${teaching.quiz_id}`}
                          className="text-[11.5px] font-medium text-muted hover:text-fg"
                        >
                          Edit quiz
                        </Link>
                      )}
                      {!teaching.quiz_id && canQuiz && (
                        <Link
                          href={`/admin/academy/quizzes/new?teaching=${teaching.id}`}
                          className="text-[11.5px] font-medium text-muted hover:text-fg"
                        >
                          Add quiz
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
