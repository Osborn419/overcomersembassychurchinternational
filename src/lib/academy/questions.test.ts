import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuestionOrder, questionsForAttempt } from "./questions";

const rows = [{ id: "question-a" }, { id: "question-b" }, { id: "question-c" }];

test("an attempt keeps its stored question order and does not absorb new questions", () => {
  const withNewQuestion = [...rows, { id: "question-new" }];
  assert.deepEqual(
    questionsForAttempt(withNewQuestion, JSON.stringify(["question-c", "question-a"])),
    [{ id: "question-c" }, { id: "question-a" }],
  );
});

test("a removed or duplicated stored question fails closed", () => {
  assert.equal(questionsForAttempt(rows.slice(0, 2), ["question-a", "question-missing"]), null);
  assert.equal(questionsForAttempt(rows, ["question-a", "question-a"]), null);
});

test("legacy attempts without an order use the available approved rows", () => {
  assert.deepEqual(questionsForAttempt(rows, []), rows);
  assert.deepEqual(questionsForAttempt(rows, "not-json"), rows);
  assert.deepEqual(parseQuestionOrder([1, "question-a", null]), ["question-a"]);
});
