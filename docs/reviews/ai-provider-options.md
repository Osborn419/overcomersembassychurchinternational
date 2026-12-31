# OECI AI Church Assistant — no-cost provider decision

## Current decision

The church's current requirement is **zero paid services**. Do not configure a paid API, add a payment card, enable billing, or use an automatic paid fallback. OpenAI and Anthropic APIs are usage-billed and are not selected for the current deployment.

Do not configure Gemini for the public OECI website. Google's current Gemini API terms restrict use as part of a website, application or service likely to be accessed by people under 18.

## Best free hosted candidate to investigate: Cloudflare Workers AI

Cloudflare Workers AI currently provides a Free-plan allocation of **10,000 Neurons per day at no charge**. Cloudflare says that once the free allocation is exhausted, further requests fail; the account must move to a paid Workers plan to continue beyond the free allocation. This makes a strict no-paid setup technically possible, provided the account is kept on the Free plan, no paid plan or add-on is enabled, and the application fails closed when the quota is exhausted.

Cloudflare also documents that standard inference inputs and outputs are processed only as needed to provide the response and are not retained afterward, and that Workers AI customer content is not used to train models. Stateful storage, application logging, or other connected services can change the retention outcome, so those must remain disabled for prompts and responses.

Cloudflare's AI Services Acceptable Use Policy expressly applies to customer End Users, requires transparency, and makes the customer responsible for applicable privacy notices and a lawful basis for prompts and logs. Cloudflare's current privacy policy states that its websites, interactive elements and services are not intended or designed to attract users under 16. The announced lowering of Cloudflare's account/service age threshold from 18 to 16 is scheduled to take effect on 15 January 2027. Because OECI is a public website that may be accessed by under-16 visitors, the precise application of this rule to a server-side Workers AI integration needs written confirmation from Cloudflare before it is used.

Official Cloudflare documentation:
- [Workers AI pricing and daily free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Workers AI data usage and zero data retention](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
- [Cloudflare AI Services Acceptable Use Policy](https://www.cloudflare.com/service-specific-terms-other-terms/)
- [Cloudflare privacy policy and minimum age requirement](https://www.cloudflare.com/privacypolicy-update/)
- [OpenAI-compatible chat completions endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/)

## Other candidates reviewed

- Google Gemini API: not suitable for the OECI public site under its current under-18 app restriction.
- Groq: its current service agreement and age terms need to be checked for the intended end-user audience; its data documentation also describes limited retention in reliability and abuse cases. It is not selected.
- OpenRouter: account eligibility is restricted to people 18 or older, and API usage requires prepaid credits. It is not a strict no-paid option.
- Hugging Face: some inference options offer limited free testing, but the documented free inference facilities are not a sufficiently clear, guaranteed production allowance for the OECI public service. It is not selected.

## Safeguards required before any public activation

The current assistant already uses approved public OECI information, refuses known requests for credentials and private records, limits requests, sanitises answers, and falls back to human contact when a model is unavailable. Those controls should remain.

Before activating any hosted provider:
1. Obtain written confirmation that the provider permits this public application and its likely young end users.
2. Publish an age-appropriate AI notice and an accurate privacy explanation.
3. Minimise visitor data; do not request names, phone numbers, account details, payment information, private pastoral details, health details, passwords, PINs or OTPs.
4. Add and test age-appropriate input/output safety checks, a reporting path and a clear human escalation path.
5. Configure a server-side secret only; never expose API credentials in browser code, repository files, logs or chat.
6. Enforce a hard request/usage ceiling in the application, preserve the provider's Free plan, and fail closed at the provider's free daily limit. Do not enable paid overages or automatic provider fallback.
7. Test the deployment and public experience before a separate production approval.

## Activation state

No AI provider is currently configured, no API credential has been added, no billing method has been enabled, and `OECI_PUBLIC_ASSISTANT_ENABLED=1` must remain unset. The public assistant remains off until all provider, privacy and safety checks pass.

This review does not authorise paid services or a production deployment.

## Other provider terms checked

- [Google Gemini API Additional Terms](https://aistudio.google.com/docs/terms)
- [Groq Services Agreement](https://console.groq.com/docs/legal/services-agreement)
- [Groq data handling](https://console.groq.com/docs/your-data)
- [OpenRouter Terms of Service](https://openrouter.ai/terms)
- [OpenRouter pricing](https://openrouter.ai/pricing)
- [Hugging Face Terms of Service](https://huggingface.co/terms-of-service)
