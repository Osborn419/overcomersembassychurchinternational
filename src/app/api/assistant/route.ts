/**
 * The OECI AI Church Assistant API.
 *
 * One door in, and it is guarded on the way in and on the way out:
 *
 *   in   → feature flag, size limits, per-IP and global rate limits, a deterministic
 *          refusal for credentials, private/admin records, quiz answer keys, prompt
 *          injection and "do this for me"
 *   out  → the answer is re-read against the allow-list of links, and any phone
 *          number or mobile-money account the church has not published is treated
 *          as a fabrication and replaced with an honest fallback
 *
 * Only approved/published public content is loaded into the grounding context.
 * No private member, visitor, prayer, contact, finance, draft, or quiz answer
 * table is ever queried here.
 *
 * When no provider key is configured the route says exactly that and returns 503.
 * It never invents an answer, and it never returns a canned "AI reply" dressed up
 * as one — the widget shows the church's phone, WhatsApp and email instead.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { buildSystemPrompt, guard, HUMAN_SUPPORT, sanitiseAnswer } from "@/lib/assistant/policy";
import { getBranches, getEvents, getMinistries, getSermons, getTeachings } from "@/lib/content";
import { listPublishedFaqs } from "@/lib/ops/faq";
import { bannerFor, currentStream } from "@/lib/ops/live";
import { listPublishedSections } from "@/lib/pastor/store";
import { previewContentMode } from "@/lib/preview-mode";
import { mergeProgrammes, type Programme } from "@/lib/programmes";
import { ASSISTANT_LINKS, STARTER_QUESTIONS, type PublishedKnowledge } from "@/lib/assistant/knowledge";
import { AssistantError, askModel, providerErrorStatus, providerStatus } from "@/lib/assistant/provider";
import { rateLimit } from "@/lib/ratelimit";
import { isPublicAssistantEnabled } from "@/lib/assistant/feature";

/**
 * Load only approved/published public knowledge from the same read models the
 * public pages render. Never queries private or draft records.
 */
async function loadPublishedContext(): Promise<{
  programmes?: Programme[];
  published: PublishedKnowledge;
}> {
  if (previewContentMode()) {
    return { programmes: undefined, published: {} };
  }

  const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };

  const [events, faqs, ministries, branches, teachings, sermons, stream, bioSections] =
    await Promise.all([
      safe(() => getEvents(false), null),
      safe(() => listPublishedFaqs(), []),
      safe(() => getMinistries(), []),
      safe(() => getBranches(false), []),
      safe(() => getTeachings({ limit: 8 }), []),
      safe(() => getSermons(), []),
      safe(() => currentStream(), null),
      safe(() => listPublishedSections(), []),
    ]);

  const liveBanner = stream ? bannerFor(stream) : null;
  const liveSummary = liveBanner ? `${liveBanner.heading}: ${liveBanner.body} (/live)` : null;

  return {
    programmes: events ? mergeProgrammes({ events }) : undefined,
    published: {
      faqs: faqs.map((faq) => ({ question: faq.question, answer: faq.answer })),
      ministries: ministries.map((m) => ({ name: m.name, summary: m.summary })),
      branches: branches.filter((b) => !b.isHeadquarters).map((b) => ({ name: b.name, city: b.city, region: b.region, notes: b.notes })),
      teachings: teachings.map((t) => ({
        title: t.title,
        slug: t.slug,
        summary: t.summary,
        series: t.series,
        level: t.level,
      })),
      sermons: sermons.map((s) => ({
        title: s.title,
        slug: s.slug,
        preacher: s.preacher,
        preachedOn: s.preachedOn,
        summary: s.summary,
      })),
      liveSummary,
      pastorBiography: bioSections.map((s) => ({ heading: s.heading, body: s.body })),
    },
  };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_QUESTION = 600;
const MAX_MESSAGES = 12;

const requestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(2_000),
      }),
    )
    .min(1)
    .max(MAX_MESSAGES),
});

/** Feature status for the widget and the smoke test. No secrets, no model details. */
export async function GET() {
  if (!isPublicAssistantEnabled()) {
    return NextResponse.json(
      {
        enabled: false,
        configured: false,
        starterQuestions: [],
        support: HUMAN_SUPPORT,
        guide: ASSISTANT_LINKS.assistantGuide,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }
  const status = providerStatus();
  return NextResponse.json(
    {
      enabled: true,
      configured: status.configured,
      starterQuestions: STARTER_QUESTIONS,
      support: HUMAN_SUPPORT,
      guide: ASSISTANT_LINKS.assistantGuide,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  // The raw address is never stored or logged; it is only a bucket name.
  return `assistant:${ip.slice(0, 64)}`;
}

export async function POST(request: Request) {
  if (!isPublicAssistantEnabled()) {
    return NextResponse.json(
      {
        status: "disabled",
        message: "The public church assistant is currently turned off.",
        support: HUMAN_SUPPORT,
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
  const status = providerStatus();

  const perClient = rateLimit(clientKey(request), 12, 300);
  const global = rateLimit("assistant:global", 240, 3600);
  if (!perClient.allowed || !global.allowed) {
    const retryAfter = Math.max(perClient.retryAfterSeconds, global.retryAfterSeconds, 1);
    return NextResponse.json(
      {
        status: "rate_limited",
        message:
          "That is a lot of questions in a short time. Please wait a moment and try again, or contact the church office.",
        retryAfterSeconds: retryAfter,
        support: HUMAN_SUPPORT,
      },
      { status: 429, headers: { "retry-after": String(retryAfter), "cache-control": "no-store" } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ status: "bad_request", message: "Please send a question." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { status: "bad_request", message: "That message was too long or empty. Please shorten it and try again." },
      { status: 400 },
    );
  }

  // Only the visitor's side of the conversation is trusted; assistant turns are
  // replayed for context but re-checked for length above.
  const messages = parsed.data.messages;
  const last = [...messages].reverse().find((message) => message.role === "user");
  if (!last) {
    return NextResponse.json({ status: "bad_request", message: "Please ask a question." }, { status: 400 });
  }
  if (last.content.length > MAX_QUESTION) {
    return NextResponse.json(
      { status: "bad_request", message: "Please keep the question under 600 characters." },
      { status: 400 },
    );
  }

  // Check every submitted user turn, not just the latest one. A previously
  // refused personal-data message must not be forwarded again in later context.
  const verdict = [...messages]
    .reverse()
    .filter((message) => message.role === "user")
    .map((message) => guard(message.content))
    .find((result) => result.action === "refuse") ?? { action: "answer" as const };
  if (verdict.action === "refuse") {
    return NextResponse.json(
      {
        status: "ok",
        answer: verdict.message,
        links: [ASSISTANT_LINKS.contact, ASSISTANT_LINKS.help],
        refused: verdict.topic,
        support: HUMAN_SUPPORT,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  if (!status.configured) {
    return NextResponse.json(
      {
        status: "unconfigured",
        message:
          "The AI assistant is not switched on yet: this deployment has no model provider key. " +
          "Nothing here is simulated — please contact the church office and a person will answer.",
        missing: status.missing,
        support: HUMAN_SUPPORT,
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const context = await loadPublishedContext();
    const raw = await askModel({
      system: buildSystemPrompt(context.programmes, context.published),
      messages: messages.map((message) => ({ role: message.role, content: message.content })),
    });
    const safe = sanitiseAnswer(raw);
    return NextResponse.json(
      {
        status: "ok",
        answer: safe.answer,
        links: safe.links,
        replaced: safe.replaced,
        support: HUMAN_SUPPORT,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    const mapped = providerErrorStatus(error);
    // Diagnostic is intentionally metadata-only: never log prompts, account IDs,
    // credentials, raw provider responses, or stack traces.
    console.error("[oeci-assistant] provider request failed", {
      provider: status.configured ? status.provider : "unconfigured",
      model: status.configured ? status.model : undefined,
      code: mapped.code,
      providerHttpStatus: error instanceof AssistantError ? error.status ?? null : null,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    // No stack traces, no provider payloads, no key material in the response.
    return NextResponse.json(
      {
        status: mapped.code === "rate_limited" ? "rate_limited" : "unavailable",
        code: mapped.code,
        message:
          mapped.code === "timeout"
            ? "The assistant took too long to answer. Rather than guess, please contact the church office " +
              `on ${HUMAN_SUPPORT.phone} (WhatsApp: ${HUMAN_SUPPORT.whatsappUrl}) or ${HUMAN_SUPPORT.email}.`
            : "The assistant could not answer just now. Rather than guess, I would rather you had a person: " +
              `please contact the church office on ${HUMAN_SUPPORT.phone} (WhatsApp: ${HUMAN_SUPPORT.whatsappUrl}) or ${HUMAN_SUPPORT.email}.`,
        support: HUMAN_SUPPORT,
      },
      { status: mapped.status, headers: { "cache-control": "no-store" } },
    );
  }
}
