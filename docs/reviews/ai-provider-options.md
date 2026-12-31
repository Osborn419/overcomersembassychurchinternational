# OECI AI Church Assistant — Cloudflare Free-plan implementation

## Current decision

OECI has set a strict **zero paid services** requirement. Do not configure OpenAI or Anthropic API keys, add a payment method, enable billing, upgrade to a paid plan, or use a paid fallback. Gemini must not be configured for the public OECI website because Google's current API terms restrict its use in a website, application or service likely to be accessed by under-18s.

Cloudflare Workers AI is the only provider prepared for the public assistant, and only on the Workers Free plan. The code does not automatically select or fall back to another provider.

## Free plan and quota

Cloudflare's published Workers AI allowance is **10,000 Neurons per day** on Workers Free. On that plan, operations that exceed the allocation fail. The Workers Paid plan charges for use beyond the same free daily allocation, so OECI must remain on Workers Free and must not add paid billing or upgrade. Some models require a paid plan; they are not allowed for OECI.

The configured default model is `@cf/google/gemma-4-26b-a4b-it`. Cloudflare's model documentation lists it for Workers AI, and Cloudflare's model availability announcement lists it among models available on Workers Free. Its model-page token prices are accounting rates; the Free plan allowance is measured in Neurons, not a separate unlimited free token allotment.

Cloudflare quota exhaustion returns a rate-limit response. OECI's provider adapter maps that response to a stop and does not retry against OpenAI, Gemini, Anthropic, or any other service. The existing assistant request limits and 520-token maximum output remain in place.

## Data handling

Cloudflare states that, for standard inference requests that do not use stateful features, inputs and outputs are not retained once they are no longer needed to process the request and deliver the response. Cloudflare also says Workers AI Customer Content is not used to train its models.

Do not enable AI Gateway prompt/response logging, application logging of user prompts, caching of prompt contents, Workers AI stateful storage, or other stateful features for this integration. The OECI assistant must continue sending only the visitor's question and approved public church context; it must never query member, visitor, giving, attendance, prayer, contact, quiz-answer, credential or administrator data.

## End-user, privacy and age considerations

Cloudflare's current Privacy Policy (effective November 4, 2025) expressly excludes customer-owned domains, websites, APIs, applications and networks from that policy. It says customers are responsible for their own policies and compliance for End Users interacting with their services. Its statement that Cloudflare Websites and Services are not intended for people under 18 is in the section describing Cloudflare-operated websites and services; it is not, by itself, a blanket age prohibition on a customer-built website using Workers AI.

Cloudflare's AI Services Acceptable Use Policy does apply to customers and people they allow to use AI Services, including End Users. It requires customer responsibility for intended use, transparency, notices, lawful basis for personal data processing and compliance with applicable law. The published AI Policy does not state a categorical minimum age for End Users of customer-built applications.

Accordingly, the previous interpretation that OECI must obtain a written under-16 exception from Cloudflare was too restrictive and is removed. OECI must still meet all applicable legal requirements for its audience, use an age-appropriate notice, avoid collecting or forwarding sensitive personal information, and maintain human escalation. A warning is not a waiver of privacy law or a substitute for any consent that may be legally required.

Cloudflare has announced a revised Privacy Policy effective January 15, 2027. Re-check the version in force when the assistant is launched and during ongoing operation.


## Implementation added to the review branch

- Added a Cloudflare Workers AI adapter using the documented OpenAI-compatible `/v1/chat/completions` endpoint.
- The account ID is validated as a 32-character hexadecimal value and used only on the server.
- The API token is read only from the server environment and is never included in status responses or client bundles.
- The default model is `@cf/google/gemma-4-26b-a4b-it`; the output is capped at 520 tokens and `rejectIfBusy` is requested.
- HTTP 429 (including the documented exhausted-free-allocation response) stops the request. No provider fallback exists.
- Provider choice must be explicit. Credentials for another provider cannot be selected accidentally.
- The public assistant is disabled unless all four values are set:
  - `OECI_ASSISTANT_PROVIDER=cloudflare`
  - `OECI_AI_PROVIDER_TERMS_APPROVED=1`
  - `OECI_FREE_TIER_CONFIRMED=1`
  - `OECI_PUBLIC_ASSISTANT_ENABLED=1`

The last three flags must not be set until an authorised church account holder has reviewed the applicable Cloudflare AI terms, confirmed the Workers Free plan with no paid billing, and the church approves the visitor notice and safeguards. No credentials have been added to this branch or to Vercel.

## Remaining safeguards before public activation

1. Have an authorised adult church account owner manage the Cloudflare account on the Workers Free plan. Confirm the selected model is available on Free, and do not add a payment method, enable paid billing, or upgrade.
2. Review the Cloudflare AI Services Acceptable Use Policy and the current self-serve agreement; record the church's approval of the chosen model and service configuration.
3. Publish an age-appropriate AI notice and an accurate privacy explanation for visitors.
4. Minimise data. Tell visitors not to submit names, phone numbers, payment information, private pastoral details, health details, passwords, PINs, OTPs or other personal/sensitive material.
5. Add and test age-appropriate input and output safety checks, a reporting path and a clear human escalation path.
6. Add a deployment smoke test and verify that quota exhaustion returns a human-support fallback with no alternate provider call.
7. Complete the review-branch CI checks. Production requires a separate approval.

## Official sources checked 31 December 2026

- [Workers AI pricing and Free-plan daily allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Gemma 4 model card](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)
- [Workers AI model availability for Workers Free](https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/)
- [OpenAI-compatible Workers AI endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/)
- [Workers AI error codes, including exhausted free allocation](https://developers.cloudflare.com/workers-ai/platform/errors/)
- [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
- [Current Cloudflare Privacy Policy](https://www.cloudflare.com/privacypolicy/)
- [Updated Privacy Policy effective January 15, 2027](https://www.cloudflare.com/privacypolicy-update/)
- [Cloudflare AI Services Acceptable Use Policy](https://www.cloudflare.com/service-specific-terms-other-terms/)
- [Cloudflare announcement of the January 15, 2027 terms changes](https://blog.cloudflare.com/terms-and-privacy-policy-update/)
