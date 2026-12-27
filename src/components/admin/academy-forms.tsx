"use client";

import { useActionState } from "react";
import { useState } from "react";
import { Notice } from "@/components/ui";
import { Field, Check } from "@/components/forms/form-shell";
import {
  saveTeaching,
  saveQuiz,
  saveQuestion,
  toggleTeachingPublished,
  toggleQuizPublished,
  deleteQuestion,
  type ContentState,
} from "@/lib/actions/academy-admin";

export function TeachingForm({
  teaching,
}: {
  teaching?: {
    id: string;
    title: string;
    summary: string | null;
    body: string | null;
    series: string | null;
    level: string;
    estimatedMinutes: number | null;
    scriptureRefs: string[];
    isPublished: boolean;
  };
}) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(saveTeaching, null);

  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && (
        <Notice tone={state.fieldErrors ? "warning" : "error"}>{state.message}</Notice>
      )}
      {teaching && <input type="hidden" name="id" value={teaching.id} />}

      <Field label="Title" name="title" required defaultValue={teaching?.title} error={state?.fieldErrors?.title} />
      <Field
        label="Summary"
        name="summary"
        type="textarea"
        rows={2}
        required
        defaultValue={teaching?.summary ?? ""}
        error={state?.fieldErrors?.summary}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Series" name="series" defaultValue={teaching?.series ?? ""} placeholder="e.g. Foundation Series" />
        <Field
          label="Level"
          name="level"
          type="select"
          defaultValue={teaching?.level ?? "foundations"}
          options={[
            { value: "foundations", label: "Foundations" },
            { value: "intermediate", label: "Growing" },
            { value: "advanced", label: "Leadership" },
          ]}
        />
        <Field
          label="Reading time (min)"
          name="estimatedMinutes"
          type="number"
          min={1}
          max={180}
          defaultValue={teaching?.estimatedMinutes ?? 10}
        />
      </div>
      <Field
        label="Scripture references"
        name="scripture"
        defaultValue={teaching?.scriptureRefs.join(", ") ?? ""}
        hint="Separate with commas, e.g. Hebrews 6:1-2, John 3:16"
      />
      <Field
        label="Teaching body"
        name="body"
        type="textarea"
        rows={14}
        required
        defaultValue={teaching?.body ?? ""}
        hint="Use ## for a heading, - for a list item, > for a quotation."
        error={state?.fieldErrors?.body}
      />
      <Check name="publish" label="Publish this teaching to the Academy" defaultChecked={teaching?.isPublished} />

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : teaching ? "Save teaching" : "Create teaching"}
      </button>
    </form>
  );
}

export function QuizForm({
  quiz,
  teachings,
}: {
  quiz?: {
    id: string;
    teachingId: string | null;
    title: string;
    instructions: string | null;
    passMark: number;
    timeLimit: number | null;
    maxAttempts: number | null;
    shuffle: boolean;
    isPublished: boolean;
  };
  teachings: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(saveQuiz, null);

  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && (
        <Notice tone={state.fieldErrors ? "warning" : "error"}>{state.message}</Notice>
      )}
      {quiz && <input type="hidden" name="id" value={quiz.id} />}

      <Field label="Quiz title" name="title" required defaultValue={quiz?.title} error={state?.fieldErrors?.title} />
      <Field
        label="Linked teaching"
        name="teachingId"
        type="select"
        defaultValue={quiz?.teachingId ?? ""}
        options={[{ value: "", label: "Not linked" }, ...teachings]}
      />
      <Field
        label="Instructions"
        name="instructions"
        type="textarea"
        rows={3}
        defaultValue={quiz?.instructions ?? ""}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Pass mark (%)" name="passMark" type="number" min={1} max={100} defaultValue={quiz?.passMark ?? 70} required error={state?.fieldErrors?.passMark} />
        <Field
          label="Time limit (min)"
          name="timeLimit"
          type="number"
          min={1}
          max={240}
          defaultValue={quiz?.timeLimit ?? ""}
          hint="Blank = no limit"
          error={state?.fieldErrors?.timeLimit}
        />
        <Field
          label="Attempt limit"
          name="maxAttempts"
          type="number"
          min={1}
          max={50}
          defaultValue={quiz?.maxAttempts ?? ""}
          hint="Blank = unlimited"
          error={state?.fieldErrors?.maxAttempts}
        />
      </div>
      <Check name="shuffle" label="Shuffle question order for each member" defaultChecked={quiz?.shuffle ?? true} />
      <Check name="publish" label="Publish this quiz" defaultChecked={quiz?.isPublished} />

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : quiz ? "Save quiz" : "Create quiz"}
      </button>
    </form>
  );
}

export function QuestionForm({ quizId }: { quizId: string }) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(saveQuestion, null);
  const [type, setType] = useState("single_choice");

  return (
    <form action={action} className="space-y-3">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && (
        <Notice tone={state.fieldErrors ? "warning" : "error"}>{state.message}</Notice>
      )}
      <input type="hidden" name="quizId" value={quizId} />

      <Field label="Question" name="prompt" type="textarea" rows={2} required error={state?.fieldErrors?.prompt} />

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="q-type" className="field-label">
            Type
          </label>
          <select
            id="q-type"
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value)}
            className="field-input"
          >
            <option value="single_choice">Multiple choice (one answer)</option>
            <option value="multiple_choice">Multiple choice (several answers)</option>
            <option value="true_false">True or false</option>
          </select>
        </div>
        <div>
          <label htmlFor="q-difficulty" className="field-label">
            Difficulty
          </label>
          <select id="q-difficulty" name="difficulty" defaultValue="medium" className="field-input">
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </div>
        <Field label="Points" name="points" type="number" min={1} max={10} defaultValue={1} />
      </div>

      {type === "true_false" ? (
        <Field
          label="Correct answer"
          name="correct"
          required
          placeholder="true or false"
          hint="Options are generated automatically as True / False."
          error={state?.fieldErrors?.correct}
        />
      ) : (
        <>
          <Field
            label="Options"
            name="options"
            type="textarea"
            rows={4}
            required
            hint="One option per line. Option letters are assigned automatically: a, b, c…"
            error={state?.fieldErrors?.options}
          />
          <Field
            label="Correct option letter(s)"
            name="correct"
            required
            placeholder="a  or  a,c"
            error={state?.fieldErrors?.correct}
          />
        </>
      )}

      <Field
        label="Explanation shown after marking"
        name="explanation"
        type="textarea"
        rows={2}
        hint="Optional but strongly encouraged — this is where members learn."
      />

      <button type="submit" className="btn btn-ink btn-sm" disabled={pending}>
        {pending ? "Adding…" : "Add question"}
      </button>
    </form>
  );
}

export function PublishToggle({
  id,
  published,
  kind,
}: {
  id: string;
  published: boolean;
  kind: "teaching" | "quiz";
}) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(
    kind === "teaching" ? toggleTeachingPublished : toggleQuizPublished,
    null,
  );
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className={`text-[11.5px] font-semibold ${
          published ? "text-muted hover:text-danger-fg" : "text-ok-fg"
        } hover:underline`}
      >
        {pending ? "…" : published ? "Unpublish" : "Publish"}
      </button>
      {state && !state.ok && state.message && (
        <span className="ml-1 text-[10.5px] text-danger-fg">{state.message}</span>
      )}
    </form>
  );
}

export function DeleteQuestionForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(deleteQuestion, null);
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="text-[11px] text-danger-fg hover:underline">
        Delete
      </button>
    );
  }
  return (
    <form action={action} className="inline-flex items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-[11px] font-semibold text-danger-fg" disabled={pending}>
        {pending ? "…" : "Confirm"}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="text-[11px] text-muted">
        Cancel
      </button>
      {state && !state.ok && state.message && <span className="text-[10px] text-danger-fg">{state.message}</span>}
    </form>
  );
}
