/**
 * Server-side marking.
 *
 * Scores are NEVER accepted from the browser. The client submits question IDs and
 * selected option IDs; this module loads the answer key, marks the attempt, and
 * returns per-question feedback. Explanations are only released after submission.
 */

export type QuestionType = "single_choice" | "multiple_choice" | "true_false";

export interface QuestionOption {
  id: string;
  label: string;
}

export interface StoredQuestion {
  id: string;
  prompt: string;
  type: QuestionType;
  options: QuestionOption[];
  /** For single_choice / true_false: one option id. For multiple_choice: list. */
  correct: unknown;
  explanation: string | null;
  points: number;
  sort_order: number;
}

export type SubmittedAnswer = { questionId: string; selected: string[] };

export interface MarkedAnswer {
  questionId: string;
  selected: string[];
  correct: string[];
  isCorrect: boolean;
  pointsAwarded: number;
  pointsPossible: number;
  explanation: string | null;
  /** Partial credit ratio for multiple-choice questions. */
  ratio: number;
}

export interface MarkingResult {
  answers: MarkedAnswer[];
  totalPoints: number;
  possiblePoints: number;
  percent: number;
  passed: boolean;
  correctCount: number;
  questionCount: number;
}

export function correctOptionIds(question: Pick<StoredQuestion, "type" | "correct" | "options">): string[] {
  const raw = question.correct;
  const values: string[] = Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === "string"
      ? safeJsonArray(raw)
      : raw == null
        ? []
        : [String(raw)];

  const valid = new Set(question.options.map((option) => option.id));
  const filtered = values.filter((value) => valid.has(value));
  if (question.type === "multiple_choice") return [...new Set(filtered)].sort();
  return filtered.slice(0, 1);
}

function safeJsonArray(value: string): string[] {
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed.map(String) : [trimmed];
    } catch {
      return [trimmed];
    }
  }
  return [trimmed];
}

function normaliseSelection(selected: string[] | undefined, question: StoredQuestion): string[] {
  const valid = new Set(question.options.map((option) => option.id));
  const unique = [...new Set((selected ?? []).filter((id) => valid.has(id)))].sort();
  // A single-choice question that arrives with several selections is ambiguous:
  // mark it as unanswered rather than guessing which option the member meant.
  if (question.type !== "multiple_choice" && unique.length > 1) return [];
  return unique;
}

export function markAttempt(
  questions: StoredQuestion[],
  submitted: SubmittedAnswer[],
  passMarkPercent: number,
): MarkingResult {
  const byQuestion = new Map(submitted.map((answer) => [answer.questionId, answer.selected]));
  let totalPoints = 0;
  let possiblePoints = 0;
  let correctCount = 0;

  const answers: MarkedAnswer[] = questions.map((question) => {
    const expected = correctOptionIds(question);
    const selected = normaliseSelection(byQuestion.get(question.id), question);
    const points = Math.max(0, Number(question.points) || 1);
    possiblePoints += points;

    let ratio = 0;
    if (expected.length > 0) {
      if (question.type === "multiple_choice") {
        // Partial credit: reward correct choices, penalise wrong ones.
        const hits = selected.filter((id) => expected.includes(id)).length;
        const misses = selected.filter((id) => !expected.includes(id)).length;
        ratio = Math.max(0, (hits - misses) / expected.length);
      } else {
        ratio = selected.length === 1 && selected[0] === expected[0] ? 1 : 0;
      }
    }

    const pointsAwarded = Math.round(points * ratio);
    totalPoints += pointsAwarded;
    const isCorrect = ratio === 1;
    if (isCorrect) correctCount += 1;

    return {
      questionId: question.id,
      selected,
      correct: expected,
      isCorrect,
      pointsAwarded,
      pointsPossible: points,
      explanation: question.explanation,
      ratio,
    };
  });

  const percent = possiblePoints > 0 ? Math.round((totalPoints / possiblePoints) * 100) : 0;
  return {
    answers,
    totalPoints,
    possiblePoints,
    percent,
    passed: percent >= passMarkPercent,
    correctCount,
    questionCount: questions.length,
  };
}

/** Deterministic-but-unpredictable shuffle used for question ordering. */
export function shuffleWithSeed<T>(items: T[], seed: string): T[] {
  const output = [...items];
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return Math.abs(state) / 2 ** 31;
  };
  for (let i = output.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [output[i], output[j]] = [output[j], output[i]];
  }
  return output;
}
