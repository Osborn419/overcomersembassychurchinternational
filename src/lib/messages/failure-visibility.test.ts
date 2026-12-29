/**
 * Secondary-write failures must be visible to a person, not just to a caller.
 *
 * These are **static guardrails**, in the same spirit as `layout.test.ts`: the
 * behaviour itself is covered against a real database in `store.test.ts`, and
 * what is checked here is that the screens and the server action are wired to
 * it — the failure record reaches the inbox, can be reviewed, and the log line
 * says nothing about the sender.
 *
 * A silent counter is exactly the defect these tests exist to prevent: the
 * store could return `secondaryFailures` forever and no one would ever see it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const source = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("the inbox lists unresolved secondary-write failures and offers to review them", () => {
  const inbox = source("src/app/admin/messages/page.tsx");

  assert.match(inbox, /listWriteFailures\(appStore/, "the inbox reads the recorded failures");
  assert.match(inbox, /writeFailureCount\(appStore/, "and counts them for the banner");
  assert.match(inbox, /failedWriteTotal > 0/, "the banner appears only when there is something to say");
  assert.match(inbox, /AcknowledgeWriteFailuresForm/, "an administrator can mark them as reviewed");
  assert.match(inbox, /WRITE_FAILURE_LABELS\[failure\.kind\]/, "the kind is named, not a bare number");
  assert.match(inbox, /href=\{`\/admin\/messages\/\$\{failure\.message_id\}`\}/, "each one links to its message");
});

test("one message's page shows its own incomplete record", () => {
  const detail = source("src/app/admin/messages/[id]/page.tsx");
  assert.match(detail, /writeFailuresForMessage\(appStore, id\)/);
  assert.match(detail, /could not be written/i, "the page says so in words");
});

test("the submission action consumes the count and logs only safe facts", () => {
  const action = source("src/lib/actions/public.ts");

  assert.match(action, /saved\.failureKinds/, "the returned failures are consumed, not discarded");
  assert.match(action, /recordWriteFailure\(appStore/, "an activity-log failure is recorded too");

  /*
   * The log line is the one place a mistake would be permanent and searchable.
   * Pull it out and check that it interpolates the reference and the kinds only.
   */
  const start = action.indexOf("[contact] message");
  assert.ok(start > -1, "the safe log line exists");
  const line = action.slice(start, action.indexOf(");", start));

  assert.match(line, /saved\.reference/, "the reference identifies the message");
  assert.match(line, /kinds\.join/, "the failing writes are named");
  for (const forbidden of ["fullName", "email", "phone", "message,", "subject"]) {
    assert.ok(!line.includes(forbidden), `the log line must not interpolate ${forbidden}`);
  }
});

test("the failure table is part of migration 010 and is privacy-shaped", () => {
  const schema = source("src/lib/db/schema.ts");
  assert.match(schema, /CREATE TABLE IF NOT EXISTS contact_message_write_failures/);
  assert.match(schema, /kind\s+text NOT NULL CHECK \(kind IN \('timeline', 'queue', 'activity'\)\)/);
  assert.match(schema, /resolved_at timestamptz/, "reviewing is recorded, not a deletion");

  // No column may hold message content or contact details.
  const table = schema.slice(
    schema.indexOf("CREATE TABLE IF NOT EXISTS contact_message_write_failures"),
    schema.indexOf("CREATE INDEX IF NOT EXISTS contact_message_write_failures_open_idx"),
  );
  for (const forbidden of ["body", "message text", "full_name", "email", "phone"]) {
    assert.ok(!table.includes(forbidden), `the failure table must not store ${forbidden}`);
  }
});
