import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AttemptRunner } from "@/components/academy/attempt-runner";
import { getActor } from "@/lib/auth/session";
import { q, queryOne } from "@/lib/db";

export const metadata: Metadata = { title: "Assessment", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

interface QuestionRow {
  id: string;
  prompt: string;
  type: string;
  options: unknown;
  points: number;
}

function parseOptions(value: unknown): { id: string; label: string }[] {
  let raw: unknown[] = [];
  if (Array.isArray(value)) {
    raw = value;
  } else if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) raw = parsed;
    } catch {
      return [];
    }
  }

  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const option = item as Record<string, unknown>;
    if (typeof option.id !== "string" || typeof option.label !== "string") return [];
    return [{ id: option.id, label: option.label }];
  });
}
export default async function AttemptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  if (!actor) redirect(`/login?next=${encodeURIComponent(`/academy/attempt/${id}`)}`);

  const attempt = await queryOne<{
    id: string;
    profile_id: string;
    quiz_id: string;
    status: string;
    deadline_at: string | null;
    question_order: unknown;
    quiz_title: string;
    quiz_slug: string;
    teaching_slug: string | null;
    time_limit_minutes: number | null;
    pass_mark: number;
  }>(
    `SELECT a.id, a.profile_id, a.quiz_id, a.status, a.deadline_at, a.question_order,
            qz.title AS quiz_title, qz.slug AS quiz_slug, qz.time_limit_minutes, qz.pass_mark,
            t.slug AS teaching_slug
       FROM attempts a
       JOIN quizzes qz ON qz.id = a.quiz_id
       LEFT JOIN teachings t ON t.id = qz.teaching_id
      WHERE a.id = $1`,
    [id],
  );

  if (!attempt || attempt.profile_id !== actor.id) notFound();
  if (attempt.status !== "in_progress") redirect(`/academy/result/${attempt.id}`);

  const rows = await q<QuestionRow>(
    "SELECT id, prompt, type, options, points FROM questions WHERE quiz_id = $1",
    [attempt.quiz_id],
  );

  const order: string[] = Array.isArray(attempt.question_order)
    ? (attempt.question_order as string[])
    : typeof attempt.question_order === "string"
      ? JSON.parse(attempt.question_order)
      : [];

  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = order.map((questionId) => byId.get(questionId)).filter(Boolean) as QuestionRow[];

  return (
    <AttemptRunner
      attemptId={attempt.id}
      quizTitle={attempt.quiz_title}
      teachingSlug={attempt.teaching_slug}
      deadlineAt={attempt.deadline_at}
      timeLimitMinutes={attempt.time_limit_minutes}
      passMark={attempt.pass_mark}
      questions={ordered.map((question) => ({
        id: question.id,
        prompt: question.prompt,
        type: question.type,
        options: parseOptions(question.options),
        points: question.points,
      }))}
    />
  );
}
