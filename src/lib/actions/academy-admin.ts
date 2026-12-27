"use server";

import { revalidatePath } from "next/cache";
import { q, queryOne } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { recordActivity } from "@/lib/audit";
import { type PermissionKey, ForbiddenError, requirePermission } from "@/lib/rbac";

export interface ContentState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  id?: string;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 70);
}

async function guard(permission: PermissionKey) {
  const actor = await getActor();
  return requirePermission(actor, permission);
}

export async function saveTeaching(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("teachings.manage");
    const id = String(formData.get("id") ?? "") || null;
    const title = String(formData.get("title") ?? "").trim();
    const summary = String(formData.get("summary") ?? "").trim();
    const body = String(formData.get("body") ?? "").trim();
    const series = String(formData.get("series") ?? "").trim() || null;
    const level = String(formData.get("level") ?? "foundations");
    const minutes = Number(formData.get("estimatedMinutes") ?? 10) || 10;
    const scripture = String(formData.get("scripture") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const publish = formData.get("publish") === "on";

    const fieldErrors: Record<string, string> = {};
    if (title.length < 4) fieldErrors.title = "Give the teaching a clear title.";
    if (summary.length < 20) fieldErrors.summary = "Write a summary of at least 20 characters.";
    if (body.length < 100) fieldErrors.body = "The teaching body needs at least 100 characters.";
    if (!["foundations", "intermediate", "advanced"].includes(level)) fieldErrors.level = "Choose a level.";
    if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors, message: "Please fix the highlighted fields." };

    if (id) {
      const existing = await queryOne<{ slug: string; is_published: boolean }>(
        "SELECT slug, is_published FROM teachings WHERE id = $1",
        [id],
      );
      if (!existing) return { ok: false, message: "Teaching not found." };
      await q(
        `UPDATE teachings
            SET title = $2, summary = $3, body = $4, series = $5, level = $6,
                estimated_minutes = $7, scripture_refs = $8, is_published = $9,
                published_at = CASE WHEN $9 AND published_at IS NULL THEN now() ELSE published_at END,
                updated_by = $10, updated_at = now()
          WHERE id = $1`,
        [id, title, summary, body, series, level, minutes, scripture, publish, actor.id],
      );
      await recordActivity(actor, {
        action: publish ? "teaching.update_publish" : "teaching.update",
        entityType: "teaching",
        entityId: id,
        summary: `Updated teaching “${title}”`,
      });
      revalidatePath("/admin/academy");
      revalidatePath("/academy");
      return { ok: true, message: "Teaching saved.", id };
    }

    const slug = `${slugify(title)}-${Math.random().toString(36).slice(2, 6)}`;
    const rows = await q<{ id: string }>(
      `INSERT INTO teachings (slug, title, summary, body, series, level, estimated_minutes,
                              scripture_refs, is_published, published_at, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $9 THEN now() ELSE NULL END, $10, $10)
       RETURNING id`,
      [slug, title, summary, body, series, level, minutes, scripture, publish, actor.id],
    );
    await recordActivity(actor, {
      action: "teaching.create",
      entityType: "teaching",
      entityId: rows[0]?.id,
      summary: `Created teaching “${title}”`,
    });
    revalidatePath("/admin/academy");
    revalidatePath("/academy");
    return { ok: true, message: "Teaching created.", id: rows[0]?.id };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function toggleTeachingPublished(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("teachings.manage");
    const id = String(formData.get("id") ?? "");
    const teaching = await queryOne<{ title: string; is_published: boolean }>(
      "SELECT title, is_published FROM teachings WHERE id = $1",
      [id],
    );
    if (!teaching) return { ok: false, message: "Teaching not found." };
    const next = !teaching.is_published;
    await q(
      `UPDATE teachings SET is_published = $2,
              published_at = CASE WHEN $2 AND published_at IS NULL THEN now() ELSE published_at END,
              updated_at = now()
        WHERE id = $1`,
      [id, next],
    );
    await recordActivity(actor, {
      action: next ? "teaching.publish" : "teaching.unpublish",
      entityType: "teaching",
      entityId: id,
      summary: `${next ? "Published" : "Unpublished"} “${teaching.title}”`,
    });
    revalidatePath("/admin/academy");
    revalidatePath("/academy");
    return { ok: true, message: next ? "Teaching published." : "Teaching returned to draft." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Create or update a quiz attached to a teaching. */
export async function saveQuiz(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const id = String(formData.get("id") ?? "") || null;
    const teachingId = String(formData.get("teachingId") ?? "") || null;
    const title = String(formData.get("title") ?? "").trim();
    const instructions = String(formData.get("instructions") ?? "").trim();
    const passMark = Number(formData.get("passMark") ?? 70);
    const timeLimitRaw = String(formData.get("timeLimit") ?? "").trim();
    const maxAttemptsRaw = String(formData.get("maxAttempts") ?? "").trim();
    const shuffle = formData.get("shuffle") === "on";
    const publish = formData.get("publish") === "on";

    const fieldErrors: Record<string, string> = {};
    if (title.length < 4) fieldErrors.title = "Give the quiz a title.";
    if (!Number.isInteger(passMark) || passMark < 1 || passMark > 100) {
      fieldErrors.passMark = "Pass mark must be between 1 and 100.";
    }
    const timeLimit = timeLimitRaw ? Number(timeLimitRaw) : null;
    if (timeLimit != null && (!Number.isInteger(timeLimit) || timeLimit < 1 || timeLimit > 240)) {
      fieldErrors.timeLimit = "Time limit must be between 1 and 240 minutes (leave blank for none).";
    }
    const maxAttempts = maxAttemptsRaw ? Number(maxAttemptsRaw) : null;
    if (maxAttempts != null && (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 50)) {
      fieldErrors.maxAttempts = "Attempt limit must be between 1 and 50 (leave blank for unlimited).";
    }
    if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors, message: "Please fix the highlighted fields." };

    if (id) {
      if (publish) {
        const stats = await queryOne<{ total: number; drafts: number }>(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE review_status = 'draft')::int AS drafts
             FROM questions WHERE quiz_id = $1`,
          [id],
        );
        if ((stats?.total ?? 0) === 0) {
          return { ok: false, message: "Add at least one question before publishing." };
        }
        if ((stats?.drafts ?? 0) > 0) {
          return {
            ok: false,
            message: `Review and approve all ${stats?.drafts} draft question${stats?.drafts === 1 ? "" : "s"} before publishing.`,
          };
        }
      }
      await q(
        `UPDATE quizzes SET teaching_id = $2, title = $3, instructions = $4, pass_mark = $5,
                time_limit_minutes = $6, max_attempts = $7, shuffle_questions = $8,
                is_published = $9, updated_at = now()
          WHERE id = $1`,
        [id, teachingId, title, instructions, passMark, timeLimit, maxAttempts, shuffle, publish],
      );
      await recordActivity(actor, {
        action: "quiz.update",
        entityType: "quiz",
        entityId: id,
        summary: `Updated quiz “${title}”`,
      });
      revalidatePath("/admin/academy");
      return { ok: true, message: "Quiz saved.", id };
    }

    // A brand-new quiz has zero questions, so it must always start as a draft.
    const slug = `${slugify(title)}-${Math.random().toString(36).slice(2, 6)}`;
    const rows = await q<{ id: string }>(
      `INSERT INTO quizzes (teaching_id, slug, title, instructions, pass_mark, time_limit_minutes,
                            max_attempts, shuffle_questions, is_published, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9) RETURNING id`,
      [teachingId, slug, title, instructions, passMark, timeLimit, maxAttempts, shuffle, actor.id],
    );
    await recordActivity(actor, {
      action: "quiz.create",
      entityType: "quiz",
      entityId: rows[0]?.id,
      summary: `Created quiz “${title}”`,
    });
    revalidatePath("/admin/academy");
    return {
      ok: true,
      message: publish
        ? "Quiz created as a draft. Add and approve questions before publishing."
        : "Quiz created. Add questions next.",
      id: rows[0]?.id,
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Add a question to a quiz. Options arrive as one-per-line text. */
export async function saveQuestion(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const quizId = String(formData.get("quizId") ?? "");
    const prompt = String(formData.get("prompt") ?? "").trim();
    const type = String(formData.get("type") ?? "single_choice");
    const difficultyRaw = String(formData.get("difficulty") ?? "medium").trim().toLowerCase();
    const difficulty = ["easy", "medium", "hard"].includes(difficultyRaw) ? difficultyRaw : "medium";
    const explanation = String(formData.get("explanation") ?? "").trim() || null;
    const points = Number(formData.get("points") ?? 1) || 1;
    const rawOptions = String(formData.get("options") ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const correctRaw = String(formData.get("correct") ?? "").trim();

    if (!["single_choice", "multiple_choice", "true_false"].includes(type)) {
      return { ok: false, message: "Unsupported question type." };
    }
    if (prompt.length < 8) return { ok: false, fieldErrors: { prompt: "Write the question prompt." } };

    const optionLabels = type === "true_false" ? ["True", "False"] : rawOptions;
    if (optionLabels.length < 2) {
      return { ok: false, fieldErrors: { options: "Provide at least two options (one per line)." } };
    }

    const options = optionLabels.map((label, index) => ({
      id: String.fromCharCode(97 + index),
      label,
    }));

    const correctIds = correctRaw
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
      .map((value) => {
        if (type === "true_false") {
          if (["true", "t", "a", "1"].includes(value)) return "a";
          if (["false", "f", "b", "2"].includes(value)) return "b";
        }
        return value;
      });

    if (correctIds.length === 0 || correctIds.some((id) => !options.some((option) => option.id === id))) {
      return {
        ok: false,
        fieldErrors: {
          correct: `Enter the correct option letter(s): ${options.map((option) => `${option.id}=${option.label}`).join(", ")}`,
        },
      };
    }
    if (type !== "multiple_choice" && correctIds.length > 1) {
      return { ok: false, fieldErrors: { correct: "Single-choice questions accept one correct option." } };
    }

    const order = await queryOne<{ next: number }>(
      "SELECT COALESCE(MAX(sort_order), 0) + 10 AS next FROM questions WHERE quiz_id = $1",
      [quizId],
    );

    await q(
      `INSERT INTO questions
         (quiz_id, prompt, type, options, correct, explanation, points, sort_order, difficulty, origin, review_status, reviewed_by, reviewed_at)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9, 'manual', 'approved', $10, now())`,
      [
        quizId,
        prompt,
        type,
        JSON.stringify(options),
        JSON.stringify(type === "multiple_choice" ? correctIds : correctIds[0]),
        explanation,
        Math.min(10, Math.max(1, points)),
        order?.next ?? 10,
        difficulty,
        actor.id,
      ],
    );

    await recordActivity(actor, {
      action: "quiz.question_create",
      entityType: "quiz",
      entityId: quizId,
      summary: `Added a question to quiz ${quizId.slice(0, 8)}`,
    });
    revalidatePath("/admin/academy");
    return { ok: true, message: "Question added." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function deleteQuestion(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const id = String(formData.get("id") ?? "");
    const existing = await queryOne<{ quiz_id: string; is_published: boolean }>(
      `SELECT qs.quiz_id, qz.is_published
         FROM questions qs
         JOIN quizzes qz ON qz.id = qs.quiz_id
        WHERE qs.id = $1`,
      [id],
    );
    if (!existing) return { ok: false, message: "Question not found." };
    if (existing.is_published) {
      return { ok: false, message: "Unpublish the quiz before deleting a question." };
    }
    await q("DELETE FROM questions WHERE id = $1", [id]);
    await recordActivity(actor, {
      action: "quiz.question_delete",
      entityType: "question",
      entityId: id,
      summary: "Deleted a quiz question",
    });
    revalidatePath(`/admin/academy/quizzes/${existing.quiz_id}`);
    revalidatePath("/admin/academy");
    return { ok: true, message: "Question deleted." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function toggleQuizPublished(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const id = String(formData.get("id") ?? "");
    const quiz = await queryOne<{ title: string; is_published: boolean }>(
      "SELECT title, is_published FROM quizzes WHERE id = $1",
      [id],
    );
    if (!quiz) return { ok: false, message: "Quiz not found." };
    if (!quiz.is_published) {
      const stats = await queryOne<{ total: number; drafts: number }>(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE review_status = 'draft')::int AS drafts
           FROM questions WHERE quiz_id = $1`,
        [id],
      );
      if ((stats?.total ?? 0) === 0) {
        return { ok: false, message: "Add at least one question before publishing." };
      }
      if ((stats?.drafts ?? 0) > 0) {
        return {
          ok: false,
          message: `Review and approve all ${stats?.drafts} draft question${stats?.drafts === 1 ? "" : "s"} before publishing.`,
        };
      }
    }
    const next = !quiz.is_published;
    await q("UPDATE quizzes SET is_published = $2, updated_at = now() WHERE id = $1", [id, next]);
    await recordActivity(actor, {
      action: next ? "quiz.publish" : "quiz.unpublish",
      entityType: "quiz",
      entityId: id,
      summary: `${next ? "Published" : "Unpublished"} quiz “${quiz.title}”`,
    });
    revalidatePath("/admin/academy");
    revalidatePath(`/admin/academy/quizzes/${id}`);
    revalidatePath("/academy");
    return { ok: true, message: next ? "Quiz published." : "Quiz returned to draft." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Update any draft-quiz question (single_choice, multiple_choice, or true_false), its explanations, and difficulty. */
export async function updateQuestion(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const id = String(formData.get("id") ?? "").trim();
    const prompt = String(formData.get("prompt") ?? "").trim();
    const overallExplanation = String(formData.get("explanation") ?? "").trim();
    const difficultyRaw = String(formData.get("difficulty") ?? "medium").trim().toLowerCase();
    const difficulty = ["easy", "medium", "hard"].includes(difficultyRaw) ? difficultyRaw : "medium";
    const approveNow = formData.get("approve") === "on";
    const points = Number(formData.get("points") ?? 1);

    if (!id) return { ok: false, message: "Question ID is missing." };

    const existing = await queryOne<{
      quiz_id: string;
      type: string;
      is_published: boolean;
      review_status: string;
    }>(
      `SELECT qs.quiz_id, qs.type, qz.is_published, qs.review_status
         FROM questions qs
         JOIN quizzes qz ON qz.id = qs.quiz_id
        WHERE qs.id = $1`,
      [id],
    );

    if (!existing) return { ok: false, message: "Question not found." };
    if (existing.is_published) {
      return { ok: false, message: "Unpublish the quiz before editing its questions." };
    }
    if (!["single_choice", "multiple_choice", "true_false"].includes(existing.type)) {
      return { ok: false, message: "Unsupported question type." };
    }
    if (prompt.length < 12 || prompt.length > 600) {
      return { ok: false, fieldErrors: { prompt: "Use between 12 and 600 characters." } };
    }

    const ids = existing.type === "true_false" ? (["a", "b"] as const) : (["a", "b", "c", "d"] as const);
    const options = ids.map((optionId) => ({
      id: optionId,
      label:
        existing.type === "true_false"
          ? optionId === "a" ? "True" : "False"
          : String(formData.get(`option_${optionId}_label`) ?? "").trim(),
      explanation: String(formData.get(`option_${optionId}_explanation`) ?? "").trim(),
    }));

    for (const option of options) {
      if (option.label.length < 2 || option.label.length > 240) {
        return {
          ok: false,
          message: `Option ${option.id.toUpperCase()} must contain between 2 and 240 characters.`,
        };
      }
      if (option.explanation.length < 12 || option.explanation.length > 700) {
        return {
          ok: false,
          message: `The explanation for option ${option.id.toUpperCase()} must contain between 12 and 700 characters.`,
        };
      }
    }

    let correctJson: string | string[];
    if (existing.type === "multiple_choice") {
      const selected = formData
        .getAll("correct_multiple")
        .map((value) => String(value).trim().toLowerCase())
        .filter((value): value is (typeof ids)[number] => (ids as readonly string[]).includes(value));
      const uniqueSelected = [...new Set(selected)].sort();
      if (uniqueSelected.length < 2 || uniqueSelected.length > 3) {
        return {
          ok: false,
          fieldErrors: { correct: "Select 2 or 3 correct options for a multiple-choice question." },
          message: "Select 2 or 3 correct options.",
        };
      }
      correctJson = uniqueSelected;
    } else {
      const correctId = String(formData.get("correct") ?? "").trim().toLowerCase();
      if (!(ids as readonly string[]).includes(correctId)) {
        return { ok: false, fieldErrors: { correct: "Select one correct answer." }, message: "Select one correct answer." };
      }
      correctJson = correctId;
    }

    if (overallExplanation.length < 12 || overallExplanation.length > 700) {
      return {
        ok: false,
        message: "The overall explanation must contain between 12 and 700 characters.",
      };
    }
    if (!Number.isInteger(points) || points < 1 || points > 10) {
      return { ok: false, fieldErrors: { points: "Points must be between 1 and 10." } };
    }

    const nextReviewStatus = approveNow ? "approved" : existing.review_status;

    const updated = await queryOne<{ id: string }>(
      `UPDATE questions
          SET prompt = $2, options = $3::jsonb, correct = $4::jsonb,
              explanation = $5, points = $6, difficulty = $7,
              review_status = $8,
              reviewed_by = CASE WHEN $8 = 'approved' THEN $9::uuid ELSE reviewed_by END,
              reviewed_at = CASE WHEN $8 = 'approved' THEN now() ELSE reviewed_at END
        WHERE id = $1
          AND EXISTS (
            SELECT 1 FROM quizzes qz
             WHERE qz.id = questions.quiz_id AND qz.is_published = false
          )
        RETURNING id`,
      [
        id,
        prompt,
        JSON.stringify(options),
        JSON.stringify(correctJson),
        overallExplanation,
        points,
        difficulty,
        nextReviewStatus,
        actor.id,
      ],
    );

    if (!updated) {
      return { ok: false, message: "The quiz may have been published. Refresh and try again." };
    }

    await recordActivity(actor, {
      action: approveNow ? "quiz.question_update_approve" : "quiz.question_update",
      entityType: "question",
      entityId: id,
      summary: approveNow
        ? "Updated and approved a quiz question"
        : "Updated a quiz question and its answer explanations",
    });

    revalidatePath(`/admin/academy/quizzes/${existing.quiz_id}`);
    revalidatePath("/admin/academy");

    return {
      ok: true,
      message: approveNow
        ? "Question updated and approved."
        : "Question saved as draft.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Manually approve a single draft question after review. */
export async function approveQuestion(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const id = String(formData.get("id") ?? "").trim();
    if (!id) return { ok: false, message: "Question ID is missing." };

    const updated = await queryOne<{ quiz_id: string }>(
      `UPDATE questions
          SET review_status = 'approved', reviewed_by = $2, reviewed_at = now()
        WHERE id = $1
        RETURNING quiz_id`,
      [id, actor.id],
    );
    if (!updated) return { ok: false, message: "Question not found." };

    await recordActivity(actor, {
      action: "quiz.question_approve",
      entityType: "question",
      entityId: id,
      summary: "Manually approved a draft quiz question",
    });
    revalidatePath(`/admin/academy/quizzes/${updated.quiz_id}`);
    revalidatePath("/admin/academy");
    return { ok: true, message: "Question approved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Manually approve all draft questions on an unpublished quiz after review. */
export async function approveAllDraftQuestions(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const quizId = String(formData.get("quizId") ?? "").trim();
    if (!quizId) return { ok: false, message: "Quiz ID is missing." };

    const quiz = await queryOne<{ id: string; title: string; is_published: boolean }>(
      "SELECT id, title, is_published FROM quizzes WHERE id = $1",
      [quizId],
    );
    if (!quiz) return { ok: false, message: "Quiz not found." };
    if (quiz.is_published) {
      return { ok: false, message: "Unpublish the quiz before modifying question approval status." };
    }

    const updated = await q<{ id: string }>(
      `UPDATE questions
          SET review_status = 'approved', reviewed_by = $2, reviewed_at = now()
        WHERE quiz_id = $1 AND review_status = 'draft'
        RETURNING id`,
      [quizId, actor.id],
    );

    await recordActivity(actor, {
      action: "quiz.questions_approve_all",
      entityType: "quiz",
      entityId: quizId,
      summary: `Manually approved ${updated.length} draft question(s) on “${quiz.title}”`,
    });
    revalidatePath(`/admin/academy/quizzes/${quizId}`);
    revalidatePath("/admin/academy");
    return {
      ok: true,
      message: updated.length > 0
        ? `Approved ${updated.length} draft question${updated.length === 1 ? "" : "s"}. You can now publish manually.`
        : "No draft questions remained to approve.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Discard all unapproved AI-generated draft questions from an unpublished quiz. */
export async function discardDraftQuestions(
  _prev: ContentState | null,
  formData: FormData,
): Promise<ContentState> {
  try {
    const actor = await guard("quizzes.manage");
    const quizId = String(formData.get("quizId") ?? "").trim();
    if (!quizId) return { ok: false, message: "Quiz ID is missing." };

    const quiz = await queryOne<{ id: string; title: string; is_published: boolean }>(
      "SELECT id, title, is_published FROM quizzes WHERE id = $1",
      [quizId],
    );
    if (!quiz) return { ok: false, message: "Quiz not found." };
    if (quiz.is_published) {
      return { ok: false, message: "Unpublish the quiz before discarding draft questions." };
    }

    const deleted = await q<{ id: string }>(
      `DELETE FROM questions
        WHERE quiz_id = $1 AND origin = 'ai_generated' AND review_status = 'draft'
        RETURNING id`,
      [quizId],
    );

    await recordActivity(actor, {
      action: "quiz.ai_drafts_discard",
      entityType: "quiz",
      entityId: quizId,
      summary: `Discarded ${deleted.length} unapproved AI draft question(s) from “${quiz.title}”`,
    });
    revalidatePath(`/admin/academy/quizzes/${quizId}`);
    revalidatePath("/admin/academy");
    return {
      ok: true,
      message: `Discarded ${deleted.length} unapproved AI draft question${deleted.length === 1 ? "" : "s"}.`,
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}