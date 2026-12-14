# AI Church Assistant — how to switch it on safely and cheaply

Nothing was purchased, no key was created, and the assistant is still **unconfigured** in
production (`/api/assistant` reports `configured: false` and answers **503** with an honest
message). This is a recommendation for the church to decide on.

## What the code already expects

`src/lib/assistant/provider.ts` speaks two wire formats, so the church is not locked to one vendor:

| Setting | Meaning |
| --- | --- |
| `OPENAI_API_KEY` + optional `OPENAI_BASE_URL`, `OPENAI_MODEL` | Any OpenAI-compatible chat-completions endpoint |
| `ANTHROPIC_API_KEY` + optional `ANTHROPIC_BASE_URL`, `ANTHROPIC_MODEL` | Anthropic messages |
| `OECI_ASSISTANT_PROVIDER` | Optional tie-breaker when both keys exist |

The key is read only inside the server route, never exposed to the browser, and a test fails if a
`NEXT_PUBLIC_` variable or a client component ever carries one. Grounding is already in place:
answers are built from `src/lib/assistant/knowledge.ts` (approved church information only) and
`policy.ts` refuses private administrator data and out-of-scope requests. When no key is set the
route fails closed rather than guessing.

## The options, cheapest first

| Option | Card needed | Free allowance | Paid rate | Fit for this church |
| --- | --- | --- | --- | --- |
| **Google Gemini API, free tier** (e.g. a Flash-Lite model) | No | Free tier on many current models; per-minute and per-day limits are per project and shown in AI Studio | Flash-Lite tier around **$0.25–$0.30 per 1M input / $1.50–$2.50 per 1M output** | **Recommended.** No card, no billing fallback, OpenAI-compatible endpoint available |
| **Groq, free plan** | No | Small per-minute and per-day request caps (reduced on 14 Dec 2026 to 10 RPM / 100 RPD on free models) | Developer plan per token | Fine for a test, tight for a whole congregation |
| **OpenAI small model** | Yes | None | Cents per thousand conversations | Only if the church already has an account |
| **Anthropic Claude (Haiku class)** | Yes | None | Comparable per-token | Only if preferred for answer quality |

Sources: Gemini API pricing and free-tier pages (ai.google.dev, checked December 2026) and Groq's
free-plan limits (console.groq.com, checked December 2026). Limits change; read them in the
provider console before switching on.

The Gemini free tier has **no billing fallback**: exceeding the limit returns HTTP 429 and stops.
That is the behaviour we want for a church — a cap, not a surprise invoice.

## Recommended configuration

1. The church (not the developer) creates a Google AI Studio account and a **new project** used only
   for this website, so usage and keys are isolated from anything else.
2. Create one API key, restricted to that project, and paste it into Vercel as an **encrypted**
   environment variable for Production only — never into the repository, a chat, or a screenshot.
3. Set, in Vercel → Project → Settings → Environment Variables:

   ```
   OECI_ASSISTANT_PROVIDER = openai
   OPENAI_API_KEY          = <the Gemini key>
   OPENAI_BASE_URL         = https://generativelanguage.googleapis.com/v1beta/openai/
   OPENAI_MODEL            = <a current Flash-Lite model id from AI Studio>
   ```

   The compatibility endpoint means no code change: the existing OpenAI-format client is used.
4. Redeploy, then check `/api/assistant` returns `configured: true` and ask it three questions:
   a service time, the WhatsApp number, and something it cannot answer. The last must be refused,
   not invented.

## Guardrails to keep

- **Approved information only.** Keep `knowledge.ts` the single source. Any new topic (branch
  details, giving methods) goes in only after the church confirms it.
- **No private data.** The assistant must never answer questions about members, giving records,
  passwords, security settings or other people's registrations. The policy tests already assert
  this; keep them green.
- **Spend ceiling.** Free tier is the ceiling; if the church later moves to paid, set a billing
  budget alert in the provider console and keep the per-day limits low.
- **Rotation.** If a key is ever pasted anywhere public, revoke it in AI Studio, not just in Vercel.
- **Turn it off cheaply.** Deleting the env variable returns the site to the honest 503 within one
  redeploy — the widget then shows the church's contact details instead.

## Cost expectation

A busy Sunday might bring 100–300 short conversations. At roughly 1,500 tokens each, that is
0.15–0.45M tokens per day — inside a free tier's daily allowance, and still only a dollar or two
a month if it ever moved to the paid Flash-Lite rate.

## Decision needed from the church

Who holds the Google account, and which model id to use. Until that decision is made, the
assistant stays visibly unconfigured, which is the safe state.
