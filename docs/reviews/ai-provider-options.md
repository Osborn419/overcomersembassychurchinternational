# OECI AI Church Assistant — provider decision and activation gates

## Decision

Use the OpenAI API as the provider to evaluate for OECI's public church assistant. Do not activate
Gemini on the public website: Google's current Gemini API terms restrict use as part of a website,
application or service likely to be accessed by people under 18. OECI is a public church website
that may be visited by children and teenagers.

OpenAI publishes specific guidance for API applications serving under-18 users. This makes it a
more suitable candidate, but it is not permission to launch without safeguards. OpenAI's business
terms require the customer to obtain and maintain necessary end-user consents and do not permit
minors to use OpenAI Services without parent or guardian consent.

## Model and cost

The selected model for evaluation is `gpt-6-luna`, using the existing server-side Chat Completions
adapter. OpenAI currently lists standard rates of **US$0.10 per 1 million input tokens** and
**US$0.50 per 1 million output tokens**. The model's API rate-limit table shows no Free tier;
the service is usage-billed. These prices can change and are not a church-approved budget.

The adapter explicitly sends `store: false`, uses `max_completion_tokens`, and sets
`reasoning_effort: "none"` for GPT-6 requests. This prevents application-level storage of the
completion through the Chat Completions store feature. It does **not** disable standard abuse
monitoring retention.

## Privacy and youth-safety requirements

OpenAI says API content is not used to train or improve its models unless the customer opts in.
However, by default, abuse-monitoring logs may contain prompts and responses and can be retained
for up to 30 days. Zero Data Retention requires prior approval by OpenAI; it is not available simply
by setting a code or environment variable.

Before public activation, OECI must:
- Publish an age-appropriate AI notice and an updated privacy explanation.
- Obtain and maintain parental or guardian consent where required for minors.
- Prevent the assistant from requesting or accepting personal, financial, pastoral, medical,
  credential, or other sensitive information. It must continue to use approved public OECI facts
  only and never query private member, visitor, giving, attendance, prayer, contact, or administrator
  records.
- Add and test age-appropriate input and output safety filters, a way to report concerning replies,
  and a clear human escalation path to church staff.
- Ensure no personal data from children under 13 or the applicable age of digital consent is sent
  to the API unless the organisation has implemented the required Zero Data Retention controls.
- Have an authorised adult OECI account owner accept the provider terms, manage the API key, and
  approve a hard spend limit. The key must remain a server-side encrypted Vercel environment
  variable and must never be pasted into chat or committed to Git.

The current assistant already grounds answers in approved public content, refuses known requests
for private records and credentials, rate-limits requests, sanitises answers and falls back to human
contact when the provider is unavailable. Those controls are useful but do not replace the additional
youth, consent, privacy and reporting requirements above.

## Activation state

The assistant remains off until all gates are met:
1. The church's authorised adult account owner accepts the OpenAI API terms and approves billing.
2. The church adopts the required consent, privacy, safety-filter and escalation arrangements.
3. The server-side `OPENAI_API_KEY` and `OECI_ASSISTANT_PROVIDER=openai` are configured in Vercel.
4. A provider smoke test, privacy checks and youth-safety tests pass.
5. The production deployment is separately approved.

`OECI_PUBLIC_ASSISTANT_ENABLED=1` must not be set before these conditions are satisfied. Without
the feature flag and a configured key, the API remains disabled/unconfigured and does not simulate
AI answers.

## Official sources checked 31 December 2026

- Google Gemini API Terms: https://aistudio.google.com/docs/terms
- OpenAI under-18 API guidance: https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance
- OpenAI Services Agreement: https://openai.com/policies/services-agreement/
- GPT-6 Luna model and pricing: https://developers.openai.com/api/docs/models/gpt-6-luna
- OpenAI API data controls: https://developers.openai.com/api/docs/guides/your-data
