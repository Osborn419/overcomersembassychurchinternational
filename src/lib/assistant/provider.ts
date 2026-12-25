/**
 * The model call. Server only.
 *
 * The key never leaves this module: it is read from `process.env` inside a route
 * handler, which Next.js never bundles for the browser, and the route is the only
 * importer. There is no `NEXT_PUBLIC_` variable here and no key in any client
 * component — `src/lib/assistant/assistant.test.ts` enforces both.
 *
 * Two wire formats are supported, because both are common for a church that does
 * not want to be tied to one vendor:
 *   • OpenAI-compatible chat completions  (OPENAI_API_KEY, optionally OPENAI_BASE_URL
 *     for Azure, OpenRouter, Groq, Together or Gemini's compatibility endpoint)
 *   • Anthropic messages                  (ANTHROPIC_API_KEY)
 *
 * If neither key is present, `providerStatus()` says so, the route answers 503 with
 * an honest message, and the widget shows the church's contact details instead of a
 * fabricated reply.
 */
export type ProviderKind = "openai" | "anthropic";

export type ProviderConfig = {
  kind: ProviderKind;
  apiKey: string;
  model: string;
  baseUrl: string;
};

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type ProviderState =
  | { configured: true; provider: ProviderKind; model: string }
  | { configured: false; reason: "missing_api_key"; missing: string };

function env(key: string): string | undefined {
  const value = process.env[key];
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Resolve the configured provider.
 *
 * `OECI_ASSISTANT_PROVIDER` is optional: with both keys present the OpenAI-compatible
 * one wins unless the church says otherwise. The missing-variable name is reported
 * so the fix is obvious instead of a mystery 503.
 */
export function providerConfig(): ProviderConfig | null {
  const requested = env("OECI_ASSISTANT_PROVIDER")?.toLowerCase();
  const openaiKey = env("OPENAI_API_KEY");
  const anthropicKey = env("ANTHROPIC_API_KEY");

  const wantAnthropic = requested === "anthropic" || (!requested && !openaiKey && !!anthropicKey);
  const wantOpenAI = requested === "openai" || (!requested && !!openaiKey);

  if (wantAnthropic && anthropicKey) {
    return {
      kind: "anthropic",
      apiKey: anthropicKey,
      model: env("ANTHROPIC_MODEL") ?? "claude-3-5-haiku-latest",
      baseUrl: (env("ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com").replace(/\/$/, ""),
    };
  }
  if (wantOpenAI && openaiKey) {
    return {
      kind: "openai",
      apiKey: openaiKey,
      model: env("OPENAI_MODEL") ?? "gpt-4o-mini",
      baseUrl: (env("OPENAI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/$/, ""),
    };
  }
  return null;
}

export function providerStatus(): ProviderState {
  const config = providerConfig();
  if (config) return { configured: true, provider: config.kind, model: config.model };
  const requested = env("OECI_ASSISTANT_PROVIDER")?.toLowerCase();
  const missing =
    requested === "anthropic"
      ? "ANTHROPIC_API_KEY"
      : requested === "openai"
        ? "OPENAI_API_KEY"
        : "OPENAI_API_KEY or ANTHROPIC_API_KEY";
  return { configured: false, reason: "missing_api_key", missing };
}

export class AssistantError extends Error {
  readonly code: "unavailable" | "timeout" | "bad_response" | "provider_rejected";

  constructor(code: AssistantError["code"], message: string) {
    super(message);
    this.name = "AssistantError";
    this.code = code;
  }
}

const TIMEOUT_MS = 22_000;

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AssistantError("timeout", "The assistant took too long to answer.");
    }
    throw new AssistantError("unavailable", "The assistant service could not be reached.");
  }

  if (!response.ok) {
    // The provider's body can contain the key in an error string; never surface it.
    throw new AssistantError("provider_rejected", `Provider rejected the request (${response.status}).`);
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new AssistantError("bad_response", "The assistant returned an unreadable response.");
  }
}

function extractOpenAi(payload: unknown): string {
  const choices = (payload as { choices?: { message?: { content?: unknown } }[] })?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new AssistantError("bad_response", "The assistant returned an empty answer.");
  }
  return content;
}

function extractAnthropic(payload: unknown): string {
  const content = (payload as { content?: { type?: string; text?: unknown }[] })?.content;
  const text = Array.isArray(content)
    ? content.filter((part) => part.type === "text").map((part) => String(part.text ?? "")).join("\n")
    : "";
  if (!text.trim()) {
    throw new AssistantError("bad_response", "The assistant returned an empty answer.");
  }
  return text;
}

/**
 * Ask the model one question, with the system prompt and the recent conversation.
 *
 * `system` is passed separately rather than as a message, so a visitor cannot
 * promote their own text into the system role.
 */
export async function askModel(input: {
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
}): Promise<string> {
  const maxTokens = Math.min(12000, Math.max(520, Math.floor(input.maxTokens ?? 520)));
  const config = providerConfig();
  if (!config) throw new AssistantError("unavailable", "No assistant provider is configured.");

  const history = input.messages.slice(-10);

  if (config.kind === "openai") {
    const payload = await postJson(
      `${config.baseUrl}/chat/completions`,
      { authorization: `Bearer ${config.apiKey}` },
      {
        model: config.model,
        messages: [{ role: "system", content: input.system }, ...history],
        temperature: 0.2,
        max_tokens: maxTokens,
        top_p: 0.9,
        presence_penalty: 0,
        frequency_penalty: 0.2,
      },
    );
    return extractOpenAi(payload);
  }

  const payload = await postJson(
    `${config.baseUrl}/v1/messages`,
    { "x-api-key": config.apiKey, "anthropic-version": "2023-06-01" },
    {
      model: config.model,
      system: input.system,
      messages: history,
      max_tokens: maxTokens,
      temperature: 0.2,
    },
  );
  return extractAnthropic(payload);
}
