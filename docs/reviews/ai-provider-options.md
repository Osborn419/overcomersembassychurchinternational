# AI Church Assistant — provider configuration and cost safeguards

The public assistant remains disabled until a valid server-side provider key is configured and
`OECI_PUBLIC_ASSISTANT_ENABLED=1` is set. It must answer only from approved public OECI content;
it must never query member, giving, attendance, prayer, contact or administrator records.

## Current OECI integration

The application now supports a first-class Gemini configuration through Google's OpenAI-compatible
chat-completions endpoint:

| Variable | Value |
| --- | --- |
| `OECI_ASSISTANT_PROVIDER` | `gemini` |
| `GEMINI_API_KEY` | Server-side Gemini API key, never public |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` by default |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai` by default |

Google's current pricing page lists standard Gemini 3.5 Flash-Lite input and output as free of charge
on the Free tier. It is subject to account/project eligibility and per-project rate limits. Free-tier
content may be used to improve Google's products. Requests that hit rate limits or fail eligibility
must stop and show the human-support fallback; OECI must not silently fall back to paid usage.
An account with billing enabled may incur charges, so this is not a guarantee of zero cost for every
Google account. Confirm the project remains on the Free tier and has no billing enabled before
supplying a key.

Sources: Google's [OpenAI compatibility guide](https://ai.google.dev/gemini-api/docs/openai),
[models list](https://ai.google.dev/gemini-api/docs/models), and
[pricing page](https://ai.google.dev/gemini-api/docs/pricing), checked 30 December 2026.

## Other supported providers

| Provider | Variables |
| --- | --- |
| OpenAI-compatible | `OPENAI_API_KEY`, optional `OPENAI_BASE_URL`, `OPENAI_MODEL` |
| Anthropic | `ANTHROPIC_API_KEY`, optional `ANTHROPIC_BASE_URL`, `ANTHROPIC_MODEL` |

Gemini is selected by `OECI_ASSISTANT_PROVIDER=gemini`; the others can be selected with
`openai` or `anthropic`. With no key, the API reports itself unconfigured and does not fabricate
answers.

## Privacy and guardrails

- Only approved public OECI facts are placed in the system context.
- The public assistant never reads private member, visitor, giving, attendance, contact, prayer,
  credential or quiz-answer tables.
- User messages are sent to the selected model provider. Visitors should not enter passwords,
  wallet PINs, OTPs, payment details, private pastoral details or other sensitive information.
- Provider keys are server-only. They must never appear in client bundles, public environment
  variables, repository files, logs or chat.
- Rate limits and deterministic privacy refusals remain enabled. Provider failures return the
  church contact fallback rather than invented answers.

## Activation boundary

An authorised OECI account owner must confirm provider eligibility and the zero-billing posture,
then place the provider key in Vercel as a server-only encrypted Production variable. The public
assistant stays disabled until the real provider connection has been smoke-tested. No key is
stored in this repository or supplied in chat.
