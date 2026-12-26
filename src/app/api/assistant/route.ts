/**
 * The OECI AI Church Assistant API.
 *
 * One door in, and it is guarded on the way in and on the way out:
 *
 *   in   → size limits, per-IP and global rate limits, a deterministic refusal
 *          for credentials, private records, prompt injection and "do this for me"
 *   out  → the answer is re-read against the allow-list of links, and any phone
 *          number or mobile-money account the church has not published is treated
 *          as a fabrication and replaced with an honest fallback
 *
 * When no provider key is configured the route says exactly that and returns 503.
 * It never invents an answer, and it never returns a canned "AI reply" dressed up
 * as one — the widget shows the church's phone, WhatsApp and email instead.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { buildSystemPrompt, guard, HUMAN_SUPPORT, sanitiseAnswer } from "@/lib/assistant/policy";
import { getEvents } from "@/lib/content";
import { mergeProgrammes, type Programme } from "@/lib/programmes";
import { ASSISTANT_LINKS, STARTER_QUESTIONS } from "@/lib/assistant/knowledge";
import { AssistantError, askModel, providerStatus } from "@/lib/assistant/provider";
import { rateLimit } from "@/lib/ratelimit";
import { isPublicAssistantEnabled } from "@/lib/assistant/feature";

/**
 * The programme briefing, read from the same published records the pages render.
 *
 * The assistant used to be told only about the church's confirmed overlay, so a
 * programme published in /admin/events was invisible to it. Here it reads the
 * merged list instead. If the database cannot be reached the static overlay is
 * still used, and the model is never handed a programme the church unpublished.
 */
async function programmeBriefing(): Promise<Programme[] | undefined> {
  try {
    const events = await getEvents();
    return mergeProgrammes({ events });
  } catch {
    return undefined;
  }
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

  // Deterministic guard: refuses without touching the network, so it works even
  // when the provider is down or unconfigured.
  const verdict = guard(last.content);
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
    const raw = await askModel({
      system: buildSystemPrompt(await programmeBriefing()),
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
    const code = error instanceof AssistantError ? error.code : "unavailable";
    // No stack traces, no provider payloads, no key material in the response.
    return NextResponse.json(
      {
        status: "unavailable",
        code,
        message:
          "The assistant could not answer just now. Rather than guess, I would rather you had a person: " +
          `please contact the church office on ${HUMAN_SUPPORT.phone} (WhatsApp: ${HUMAN_SUPPORT.whatsappUrl}) or ${HUMAN_SUPPORT.email}.`,
        support: HUMAN_SUPPORT,
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
