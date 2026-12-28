import { test } from "node:test";
import assert from "node:assert/strict";
import { testDatabases } from "@/lib/media/test-pglite";
import { q } from "@/lib/db";
import { migrateExplicitly } from "@/lib/db/migrate";
import { getBranches, getTeachings, getTeachingBySlug, getSeries } from "@/lib/content";

test("public and member catalogue reads expose only verified teachings and approved questions", async (t) => {
  const originalEnv = process.env;
  process.env = { ...originalEnv, DB_DRIVER: "pglite", NODE_ENV: "test" };
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  try {
    await testDatabases.using("content-publication", async () => {
      await migrateExplicitly();
      t.after(async () => {
        process.env = originalEnv;
      });
      const teachings = await q<{ id: string; slug: string }>(
        `INSERT INTO teachings (slug, title, series, content_status, is_published, published_at) VALUES
          ('verified-publication', 'Verified teaching', 'Verified series', 'verified', true, now()),
          ('draft-publication', 'Draft teaching', 'Draft series', 'placeholder', true, now()),
          ('unapproved-quiz-publication', 'Approved teaching', 'Verified series', 'verified', true, now())
         RETURNING id, slug`,
      );
      const id = (slug: string) => teachings.find((row) => row.slug === slug)!.id;
      const quizzes = await q<{ id: string; slug: string }>(
        `INSERT INTO quizzes (teaching_id, slug, title, content_status, is_published) VALUES
          ($1, 'verified-quiz', 'Verified quiz', 'verified', true),
          ($2, 'draft-quiz', 'Draft quiz', 'verified', true),
          ($3, 'draft-only-quiz', 'Draft-only quiz', 'verified', true),
          ($1, 'unverified-quiz', 'Unverified quiz', 'placeholder', true)
         RETURNING id, slug`,
        [id("verified-publication"), id("draft-publication"), id("unapproved-quiz-publication")],
      );
      const quizId = (slug: string) => quizzes.find((row) => row.slug === slug)!.id;
      await q(
        `INSERT INTO questions (quiz_id, prompt, type, options, correct, review_status, origin) VALUES
          ($1, 'Approved question', 'true_false', '[]', 'true', 'approved', 'manual'),
          ($1, 'Draft generated question', 'true_false', '[]', 'true', 'draft', 'ai_generated'),
          ($2, 'Draft question', 'true_false', '[]', 'true', 'draft', 'ai_generated'),
          ($3, 'Only draft question', 'true_false', '[]', 'true', 'draft', 'ai_generated'),
          ($4, 'Unverified quiz question', 'true_false', '[]', 'true', 'approved', 'manual')`,
        [
          quizId("verified-quiz"),
          quizId("draft-quiz"),
          quizId("draft-only-quiz"),
          quizId("unverified-quiz"),
        ],
      );

      const catalogue = await getTeachings();
      assert.deepEqual(catalogue.map((teaching) => teaching.slug).sort(), [
        "unapproved-quiz-publication",
        "verified-publication",
      ]);
      const verified = catalogue.find((teaching) => teaching.slug === "verified-publication");
      assert.equal(verified?.quizId, quizId("verified-quiz"));
      assert.equal(verified?.questionCount, 1, "draft AI questions are not counted or offered");
      assert.equal(
        catalogue.find((teaching) => teaching.slug === "unapproved-quiz-publication")?.quizId,
        null,
        "a quiz with no approved questions is not offered",
      );

      assert.equal(await getTeachingBySlug("draft-publication"), null);
      const detail = await getTeachingBySlug("verified-publication");
      assert.equal(detail?.quiz?.question_count, 1);
      assert.deepEqual(await getSeries(), ["Verified series"]);

      const branch = await q<{ id: string }>(
        `INSERT INTO branches (slug, name, content_status, is_published)
         VALUES ('verified-branch', 'Verified Branch', 'verified', true) RETURNING id`,
      );
      await q(
        `INSERT INTO service_times
           (branch_id, label, day_of_week, start_time, end_time, content_status, is_published)
         VALUES
          ($1, 'Confirmed gathering', 1, '08:20', '10:30', 'verified', true),
          ($1, 'Unverified gathering', 4, '19:20', '21:00', 'placeholder', true)`,
        [branch[0]!.id],
      );
      const publicBranches = await getBranches();
      assert.deepEqual(publicBranches[0]?.services.map((service) => service.label), ["Confirmed gathering"]);
      const reviewBranches = await getBranches(true);
      assert.deepEqual(
        reviewBranches[0]?.services.map((service) => service.label).sort(),
        ["Confirmed gathering", "Unverified gathering"],
      );
    });
  } finally {
    process.env = originalEnv;
  }
});
