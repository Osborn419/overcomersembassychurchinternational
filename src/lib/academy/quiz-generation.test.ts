import test from "node:test";
import assert from "node:assert/strict";
import { parseGeneratedQuiz } from "./quiz-generation";

const question = {
  prompt: "According to the lesson, what is the main principle?",
  options: [
    { id: "a", label: "The beginning is always greater.", explanation: "The lesson does not teach this; it emphasises the importance of the conclusion." },
    { id: "b", label: "The end can be better than the beginning.", explanation: "This matches the central principle drawn from Ecclesiastes 7:8 in the lesson." },
    { id: "c", label: "Every matter depends on wealth.", explanation: "The lesson does not identify wealth as the condition for every successful conclusion." },
    { id: "d", label: "A season has no meaningful conclusion.", explanation: "This contradicts the lesson's focus on the conclusion of a matter." },
  ],
  correctOption: "b",
  explanation: "The teaching uses Ecclesiastes 7:8 to emphasise that the end of a matter can be greater than its beginning.",
};

test("accepts a complete generated question", () => {
  const result = parseGeneratedQuiz(JSON.stringify({ questions: [question] }), 1);
  assert.equal(result.length, 1);
  assert.equal(result[0].correctOption, "b");
  assert.equal(result[0].options.length, 4);
});

test("accepts JSON wrapped in a code fence", () => {
  const result = parseGeneratedQuiz("```json\n" + JSON.stringify({ questions: [question] }) + "\n```", 1);
  assert.equal(result.length, 1);
});

test("rejects a missing option explanation", () => {
  const incomplete = structuredClone(question);
  incomplete.options[0].explanation = "";
  assert.throws(
    () => parseGeneratedQuiz(JSON.stringify({ questions: [incomplete] }), 1),
    /complete questions and explanations/,
  );
});

test("rejects a question with duplicate option IDs", () => {
  const duplicate = structuredClone(question);
  duplicate.options[3].id = "c";
  assert.throws(
    () => parseGeneratedQuiz(JSON.stringify({ questions: [duplicate] }), 1),
    /four options/,
  );
});

test("rejects a response with the wrong question count", () => {
  assert.throws(
    () => parseGeneratedQuiz(JSON.stringify({ questions: [question] }), 5),
    /instead of 5/,
  );
});