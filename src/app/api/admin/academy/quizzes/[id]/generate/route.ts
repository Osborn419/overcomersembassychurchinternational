import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";

import { getActor } from "@/lib/auth/session";
import { requirePermission } from "@/lib/rbac";
import { queryOne, transaction } from "@/lib/db";
import { recordActivity } from "@/lib/audit";
import { rateLimit } from "@/lib/ratelimit";
import { askModel, providerErrorStatus, providerStatus } from "@/lib/assistant/provider";
import {
  buildQuizGenerationPrompt,
  MIN_SOURCE_LENGTH,
  parseGeneratedQuiz,
  quizGenerationRequestSchema,
} from "@/lib/academy/quiz-generation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface QuizTeachingRow {
  id: string;
  title: string;
  teaching_id: string | null;
  is_published: boolean;
  teaching_title: string | null;
  teaching_summary: string | null;
  teaching_body: string | null;
  scripture_refs: string[] | null;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await getActor();

    if (!actor) {
      return NextResponse.json(
        { error: "Please sign in before generating quiz questions." },
        { status: 401 },
      );
    }

    try {
      requirePermission(actor, "quizzes.manage");
    } catch (error) {
      return NextResponse.json(
        {
          error: error instanceof Error
            ? error.message
            : "You do not have permission to manage quizzes.",
        },
        { status: 403 },
      );
    }

    // Per-admin and global rate limits before calling any provider.
    const perAdmin = rateLimit(`quiz-gen:${actor.id}`, 6, 600);
    const global = rateLimit("quiz-gen:global", 40, 3600);
    if (!perAdmin.allowed || !global.allowed) {
      const retryAfter = Math.max(perAdmin.retryAfterSeconds, global.retryAfterSeconds, 1);
      return NextResponse.json(
        {
          status: "rate_limited",
          error: "Too many quiz generation requests in a short time. Please wait before trying again.",
          retryAfterSeconds: retryAfter,
        },
        { status: 429, headers: { "retry-after": String(retryAfter), "cache-control": "no-store" } },
      );
    }

    const provider = providerStatus();
    if (!provider.configured) {
      return NextResponse.json(
        {
          status: "unconfigured",
          error: "AI generation is not configured for this deployment yet. No questions were generated.",
          missing: provider.missing,
        },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    }

    const input = quizGenerationRequestSchema.safeParse(body);
    if (!input.success) {
      return NextResponse.json(
        { error: "Check your generation settings: choose 5, 10, 15 or 20 questions, at least one question type, and valid source text." },
        { status: 400 },
      );
    }

    const { id } = await params;
    const quiz = await queryOne<QuizTeachingRow>(
      `SELECT qz.id, qz.title, qz.teaching_id, qz.is_published,
              t.title AS teaching_title, t.summary AS teaching_summary,
              t.body AS teaching_body, t.scripture_refs
         FROM quizzes qz
         LEFT JOIN teachings t ON t.id = qz.teaching_id
        WHERE qz.id = $1`,
      [id],
    );

    if (!quiz) {
      return NextResponse.json({ error: "Quiz not found." }, { status: 404 });
    }

    if (quiz.is_published) {
      return NextResponse.json(
        { error: "Unpublish this quiz before generating questions." },
        { status: 409 },
      );
    }

    // Resolve approved source material: either administrator-provided sermon
    // transcript/notes (requires explicit approval confirmation) or linked teaching.
    let sourceTitle = quiz.teaching_title ?? quiz.title;
    let sourceSummary = quiz.teaching_summary ?? "";
    let sourceBody = quiz.teaching_body ?? "";
    let scriptureRefs = Array.isArray(quiz.scripture_refs) ? quiz.scripture_refs : [];

    if (input.data.sourceType !== "teaching" || (input.data.sourceMaterial && input.data.sourceMaterial.length > 0)) {
      if (!input.data.sourceConfirmed) {
        return NextResponse.json(
          { error: "Confirm that the supplied sermon transcript, notes or teaching material is approved before generating questions." },
          { status: 400 },
        );
      }
      sourceBody = input.data.sourceMaterial ?? "";
      sourceTitle = input.data.sourceTitle?.trim() || quiz.title;
      sourceSummary = "";
      scriptureRefs = [];
      if (sourceBody.trim().length < MIN_SOURCE_LENGTH) {
        return NextResponse.json(
          { error: `Provide at least ${MIN_SOURCE_LENGTH} characters of approved sermon transcript, notes or teaching material.` },
          { status: 400 },
        );
      }
    } else {
      if (!quiz.teaching_id || !quiz.teaching_title || !quiz.teaching_body) {
        return NextResponse.json(
          { error: "Link this quiz to a saved teaching, or paste approved sermon transcript/notes instead." },
          { status: 400 },
        );
      }
      if (quiz.teaching_body.trim().length < MIN_SOURCE_LENGTH) {
        return NextResponse.json(
          { error: "The linked teaching is too short to generate a reliable quiz." },
          { status: 400 },
        );
      }
    }

    const existing = await queryOne<{ total: number }>(
      "SELECT COUNT(*)::int AS total FROM questions WHERE quiz_id = $1",
      [quiz.id],
    );

    if (Number(existing?.total ?? 0) > 0) {
      return NextResponse.json(
        {
          error: "This quiz already has questions. Remove its existing questions first so generation does not duplicate or overwrite them.",
        },
        { status: 409 },
      );
    }

    const prompt = buildQuizGenerationPrompt({
      count: input.data.count,
      questionTypes: input.data.questionTypes,
      difficulty: input.data.difficulty,
      sourceType: input.data.sourceType,
      title: sourceTitle,
      summary: sourceSummary,
      scriptureReferences: scriptureRefs,
      body: sourceBody,
    });

    let raw: string;
    try {
      raw = await askModel({
        system: prompt.system,
        messages: [{ role: "user", content: prompt.user }],
        maxTokens: 12_000,
      });
    } catch (error) {
      const mapped = providerErrorStatus(error);
      console.error("[academy quiz generation] provider failure", mapped.code);
      const message =
        mapped.code === "timeout"
          ? "The AI provider timed out before returning questions. Please try again with fewer questions."
          : mapped.code === "rate_limited"
            ? "The AI provider is temporarily rate-limited. Please wait and try again."
            : mapped.code === "provider_rejected"
              ? "The AI provider rejected the request. Check the server provider configuration."
              : "The AI provider is unavailable right now. No questions were generated.";
      return NextResponse.json(
        { status: mapped.code, error: message },
        { status: mapped.status, headers: { "cache-control": "no-store" } },
      );
    }

    let generated;
    try {
      generated = parseGeneratedQuiz(raw, input.data.count, {
        allowedTypes: input.data.questionTypes,
        requiredDifficulty: input.data.difficulty,
      });
    } catch (error) {
      console.error("[academy quiz generation] invalid model output", error);
      return NextResponse.json(
        {
          error: error instanceof Error
            ? error.message
            : "The AI response could not be validated. Please try again.",
        },
        { status: 502 },
      );
    }

    const columnsPerRow = 11;
    const placeholders = generated.map((_, index) => {
      const n = index * columnsPerRow;
      return `($${n + 1}, $${n + 2}, $${n + 3}, $${n + 4}::jsonb, $${n + 5}::jsonb, $${n + 6}, $${n + 7}, $${n + 8}, $${n + 9}, $${n + 10}, $${n + 11})`;
    });

    const values: (string | number | null)[] = [];
    for (let index = 0; index < generated.length; index++) {
      const question = generated[index]!;
      values.push(
        quiz.id,
        question.prompt,
        question.type,
        JSON.stringify(question.options),
        JSON.stringify(question.correct),
        question.explanation,
        1,
        (index + 1) * 10,
        question.difficulty,
        "ai_generated",
        "draft",
      );
    }

    try {
      await transaction(async (tx) => {
        const current = await tx.query<{ total: number }>(
          "SELECT COUNT(*)::int AS total FROM questions WHERE quiz_id = $1",
          [quiz.id],
        );

        if (Number(current[0]?.total ?? 0) > 0) {
          throw new Error("AI_GENERATION_QUESTIONS_ALREADY_EXIST");
        }

        await tx.query(
          `INSERT INTO questions
             (quiz_id, prompt, type, options, correct, explanation, points, sort_order, difficulty, origin, review_status)
           VALUES ${placeholders.join(", ")}`,
          values,
        );

        // Defensive: ensure the quiz stays unpublished (AI content never auto-publishes).
        await tx.query(
          "UPDATE quizzes SET is_published = false, updated_at = now() WHERE id = $1",
          [quiz.id],
        );
      });
    } catch (error) {
      if (error instanceof Error && error.message === "AI_GENERATION_QUESTIONS_ALREADY_EXIST") {
        return NextResponse.json(
          { error: "Questions were added to this quiz while generation was running. Refresh the page before trying again." },
          { status: 409 },
        );
      }
      throw error;
    }

    await recordActivity(actor, {
      action: "quiz.ai_generate",
      entityType: "quiz",
      entityId: quiz.id,
      summary: `AI generated ${generated.length} draft question(s) for “${quiz.title}”`,
      metadata: {
        sourceType: input.data.sourceType,
        difficulty: input.data.difficulty,
        questionTypes: input.data.questionTypes,
        count: generated.length,
      },
    }).catch((error) => {
      console.error("[academy quiz generation] audit entry failed", error);
    });

    revalidatePath(`/admin/academy/quizzes/${quiz.id}`);
    revalidatePath("/admin/academy");
    revalidatePath("/academy");

    return NextResponse.json({
      ok: true,
      count: generated.length,
      reviewStatus: "draft",
      message: `${generated.length} draft question${generated.length === 1 ? "" : "s"} generated. Review, edit and approve every question before publishing manually.`,
    });
  } catch (error) {
    console.error("[academy quiz generation] request failed", error);
    return NextResponse.json(
      { error: "Quiz generation failed. Check the AI provider and database configuration, then try again." },
      { status: 500 },
    );
  }
}
