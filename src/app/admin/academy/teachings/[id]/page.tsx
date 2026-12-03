import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { queryOne } from "@/lib/db";
import { readingRow } from "@/lib/db/normalise";
import { TeachingForm } from "@/components/admin/academy-forms";
import { Badge } from "@/components/ui";

export const metadata = { title: "Edit teaching" };
export const dynamic = "force-dynamic";

export default async function EditTeachingPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("teachings.manage");
  const { id } = await params;
  const row = await queryOne(
    `SELECT id, title, summary, body, series, level, estimated_minutes, scripture_refs, is_published
       FROM teachings WHERE id = $1`,
    [id],
  );
  if (!row) notFound();
  const teaching = readingRow<{
    id: string;
    title: string;
    summary: string | null;
    body: string | null;
    series: string | null;
    level: string;
    estimated_minutes: number | null;
    scripture_refs: string[] | null;
    is_published: boolean;
  }>(row);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-ink">Edit teaching</h1>
          <p className="mt-1 text-[13px] text-stone">{teaching.title}</p>
        </div>
        <Badge tone={teaching.is_published ? "success" : "neutral"}>
          {teaching.is_published ? "Published" : "Draft"}
        </Badge>
      </header>
      <section className="card p-5">
        <TeachingForm
          teaching={{
            id: teaching.id,
            title: teaching.title,
            summary: teaching.summary,
            body: teaching.body,
            series: teaching.series,
            level: teaching.level,
            estimatedMinutes: teaching.estimated_minutes,
            scriptureRefs: teaching.scripture_refs ?? [],
            isPublished: teaching.is_published,
          }}
        />
      </section>
    </div>
  );
}
