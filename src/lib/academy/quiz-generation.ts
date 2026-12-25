import { z } from "zod";

const ids = ["a", "b", "c", "d"] as const;

const optionSchema = z.object({
  id: z.enum(ids),
  label: z.string().trim().min(2).max(240),
  explanation: z.string().trim().min(12).max(700),
});

const questionSchema = z.object({
  prompt: z.string().trim().min(12).max(600),
  options: z.array(optionSchema).length(4),
  correctOption: z.enum(ids),
  explanation: z.string().trim().min(12).max(700),
});

const responseSchema = z.object({
  questions: z.array(questionSchema).min(1).max(20),
});

export type GeneratedQuestion = z.infer<typeof questionSchema>;

export function parseGeneratedQuiz(raw: string, expectedCount: number): GeneratedQuestion[] {
  let cleaned = raw.trim();

  const fenced = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) cleaned = fenced[1].trim();

  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");

  if (first < 0 || last <= first) {
    throw new Error("The AI did not return a valid JSON quiz.");
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(cleaned.slice(first, last + 1));
  } catch {
    throw new Error("The AI returned unreadable quiz data.");
  }

  const validated = responseSchema.safeParse(decoded);
  if (!validated.success) {
    throw new Error("The AI response did not contain complete questions and explanations.");
  }

  if (validated.data.questions.length !== expectedCount) {
    throw new Error(`The AI returned ${validated.data.questions.length} questions instead of ${expectedCount}.`);
  }

  for (const question of validated.data.questions) {
    const optionIds = question.options.map((option) => option.id);
    if (optionIds.join(",") !== "a,b,c,d") {
      throw new Error("Every question must have four options in a, b, c, d order.");
    }

    const labels = question.options.map((option) => option.label.toLocaleLowerCase());
    if (new Set(labels).size !== 4) {
      throw new Error("A generated question contains duplicate answer options.");
    }
  }

  return validated.data.questions;
}