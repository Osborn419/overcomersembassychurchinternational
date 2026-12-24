# Migration 011 — programme confirmation

Scope: the one database change the confirmation workflow needs, and how to apply it safely to
production. It is **additive** and can be applied before the code ships.

> This is a different decision from migration 010. 010 (the contact inbox, RLS grants and the
> privilege changes) is still **NO-GO** and is not required by anything here. 011 touches no
> privilege, creates no table and removes nothing — it adds columns to `events`, fills them for the
> rows that are already public, and adds an index.

## What it does

| Statement | Why |
|---|---|
| `ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'draft'` | the queue's state: `draft`, `pending`, `approved`, `rejected` |
| `submitted_by` / `submitted_at`, `reviewed_by` / `reviewed_at`, `review_note`, `published_by` / `published_at` | who submitted, who decided, on what grounds, who published |
| `UPDATE … WHERE is_published = true AND approval_status = 'draft'` | every programme that is public today was approved by the church before this queue existed, so it is recorded as approved, with its creator as publisher where nothing better is known |
| `CREATE INDEX … events (approval_status, submitted_at DESC)` | the queue reads pending rows in the order they arrived |

Nothing is dropped, renamed or rewritten. A row that is not published stays a `draft` and does not
appear anywhere new.

## The SQL

```sql
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS submitted_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_at    timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at     timestamptz,
  ADD COLUMN IF NOT EXISTS review_note     text,
  ADD COLUMN IF NOT EXISTS published_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS published_at    timestamptz;

UPDATE events
   SET approval_status = 'approved',
       published_by    = COALESCE(published_by, created_by),
       published_at    = COALESCE(published_at, updated_at, created_at)
 WHERE is_published = true
   AND approval_status = 'draft';

CREATE INDEX IF NOT EXISTS events_approval_idx
  ON events (approval_status, submitted_at DESC);
```

The same statements are step `011_programme_confirmation` in `src/lib/db/schema.ts`, so a database
built by the application code ends up in exactly this state.

## Before

1. Back up the database (`scripts/backup-*`) and keep the file. This step is additive, but a backup
   is the only thing that makes "additive" checkable afterwards.
2. Record the counts, so the comparison after is a fact and not an impression:

```sql
SELECT count(*)                                        AS programmes,
       count(*) FILTER (WHERE is_published)            AS public_now
  FROM events;
```

## Apply

Run the three statements above in one transaction in the Supabase SQL editor:

```sql
BEGIN;
-- the ALTER, the UPDATE and the CREATE INDEX above
COMMIT;
```

## After

```sql
SELECT approval_status, count(*)
  FROM events
 GROUP BY approval_status;                    -- public rows must be 'approved'

SELECT count(*) FILTER (WHERE approval_status = 'draft')  AS still_draft,
       count(*) FILTER (WHERE is_published)               AS public_now
  FROM events;                                -- public_now must equal the number recorded before
```

Then check the site before deploying the new code, which still ignores these columns:

- `/events` lists the same programmes as before, each once;
- a programme page renders (e.g. `/events/christmas-day-programme-2026-12-25`);
- `/sitemap.xml` lists the same URLs.

## Rollback

The columns can stay: the previous code does not read them. If they must go, that is a separate,
deliberate `DROP COLUMN` with its own backup — do not run it as a reflex, because `published_by`,
`reviewed_by` and `review_note` become the only record of who approved what.

## Why 011 and not 010

010 is the contact-message block on the separate inbox workstream, and it is NO-GO. Reusing that
number would collide the day both are applied to one database, and the applied-migrations table would
say "010 applied" while meaning something else.
