/**
 * Modular server-side AI provider adapter.
 *
 * The key never leaves this module: it is read from `process.env` inside server
 * route handlers / server modules, never bundled for the browser. There is no
 * `NEXT_PUBLIC_` variable here and no key in any client component —
 * `src/lib/assistant/assistant.test.ts` enforces both.
 *
 * Four server-side provider adapters exist behind one interface. OECI's public
 * feature gate currently permits only Cloudflare Workers AI on a confirmed Free
 * plan. Paid alternatives remain unavailable to the public assistant.
 *
 * If neither key is present, `providerStatus()` reports `configured: false`
 * truthfully. This module never fabricates or simulates a model response.
 */
export type ProviderKind = "openai" | "anthropic" | "gemini" | "cloudflare";

export type ProviderConfig = {
  kind: ProviderKind;
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs?: number;
};

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type ModelRequest = {
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
};

export interface AIProviderAdapter {
  readonly kind: ProviderKind;
  readonly model: string;
  complete(request: ModelRequest): Promise<string>;
}

export type ProviderState =
  | { configured: true; provider: ProviderKind; model: string }
  | { configured: false; reason: "missing_api_key"; missing: string };

const DEFAULT_TIMEOUT_MS = 22_000;
const MIN_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 60_000;

function env(key: string): string | undefined {
  const value = process.env[key];
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function resolveTimeoutMs(): number {
  const raw = env("OECI_AI_TIMEOUT_MS");
  if (!raw) return DEFAULT_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(parsed)));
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
  const geminiKey = env("GEMINI_API_KEY");
  const openaiKey = env("OPENAI_API_KEY");
  const anthropicKey = env("ANTHROPIC_API_KEY");
  const cloudflareToken = env("CLOUDFLARE_API_TOKEN");
  const cloudflareAccountId = env("CLOUDFLARE_ACCOUNT_ID");
  const timeoutMs = resolveTimeoutMs();

  // Provider selection is always explicit. In particular, never fall back from
  // a missing Cloudflare Free-plan key to a paid provider.
  const wantGemini = requested === "gemini";
  const wantAnthropic = requested === "anthropic";
  const wantOpenAI = requested === "openai";
  const wantCloudflare = requested === "cloudflare";

  if (
    wantCloudflare &&
    cloudflareToken &&
    cloudflareAccountId &&
    /^[a-f0-9]{32}$/i.test(cloudflareAccountId)
  ) {
    return {
      kind: "cloudflare",
      apiKey: cloudflareToken,
      model: env("CLOUDFLARE_MODEL") ?? "@cf/google/gemma-4-26b-a4b-it",
      baseUrl: `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId}/ai/v1`,
      timeoutMs,
    };
  }

  if (wantGemini && geminiKey) {
    return {
      kind: "gemini",
      apiKey: geminiKey,
      model: env("GEMINI_MODEL") ?? "gemini-3.5-flash-lite",
      baseUrl: (env("GEMINI_BASE_URL") ?? "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, ""),
      timeoutMs,
    };
  }
  if (wantAnthropic && anthropicKey) {
    return {
      kind: "anthropic",
      apiKey: anthropicKey,
      model: env("ANTHROPIC_MODEL") ?? "claude-3-5-haiku-latest",
      baseUrl: (env("ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com").replace(/\/$/, ""),
      timeoutMs,
    };
  }
  if (wantOpenAI && openaiKey) {
    return {
      kind: "openai",
      apiKey: openaiKey,
      model: env("OPENAI_MODEL") ?? "gpt-6-luna",
      baseUrl: (env("OPENAI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/$/, ""),
      timeoutMs,
    };
  }
  return null;
}

export function providerStatus(): ProviderState {
  const config = providerConfig();
  if (config) return { configured: true, provider: config.kind, model: config.model };
  const requested = env("OECI_ASSISTANT_PROVIDER")?.toLowerCase();
  const missing =
    requested === "cloudflare"
      ? [
          !env("CLOUDFLARE_ACCOUNT_ID") ||
          !/^[a-f0-9]{32}$/i.test(env("CLOUDFLARE_ACCOUNT_ID") ?? "")
            ? "CLOUDFLARE_ACCOUNT_ID (32-character hexadecimal account ID)"
            : null,
          !env("CLOUDFLARE_API_TOKEN") ? "CLOUDFLARE_API_TOKEN" : null,
        ].filter(Boolean).join(", ")
      : requested === "gemini"
        ? "GEMINI_API_KEY"
        : requested === "anthropic"
          ? "ANTHROPIC_API_KEY"
          : requested === "openai"
            ? "OPENAI_API_KEY"
            : "OECI_ASSISTANT_PROVIDER must be explicitly set; public OECI currently permits cloudflare only";
  return { configured: false, reason: "missing_api_key", missing };
}

export class AssistantError extends Error {
  readonly code: "unavailable" | "timeout" | "rate_limited" | "bad_response" | "provider_rejected";
  readonly status?: number;

  constructor(code: AssistantError["code"], message: string, status?: number) {
    super(message);
    this.name = "AssistantError";
    this.code = code;
    this.status = status;
  }
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AssistantError("timeout", "The AI provider took too long to answer.");
    }
    throw new AssistantError("unavailable", "The AI provider could not be reached.");
  }

  if (response.status === 429) {
    throw new AssistantError("rate_limited", "The AI provider rate limit was reached.", 429);
  }
  if (!response.ok) {
    // The provider's body can contain sensitive data or echoed keys; never surface it.
    throw new AssistantError(
      "provider_rejected",
      `Provider rejected the request (${response.status}).`,
      response.status,
    );
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new AssistantError("bad_response", "The AI provider returned an unreadable response.");
  }
}

function extractOpenAi(payload: unknown): string {
  const choices = (payload as { choices?: { message?: { content?: unknown } }[] })?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new AssistantError("bad_response", "The AI provider returned an empty answer.");
  }
  return content;
}

function extractAnthropic(payload: unknown): string {
  const content = (payload as { content?: { type?: string; text?: unknown }[] })?.content;
  const text = Array.isArray(content)
    ? content.filter((part) => part.type === "text").map((part) => String(part.text ?? "")).join("\n")
    : "";
  if (!text.trim()) {
    throw new AssistantError("bad_response", "The AI provider returned an empty answer.");
  }
  return text;
}

/**
 * Create a concrete server-side adapter for the supplied configuration.
 * `fetchImpl` defaults to global `fetch` and is injectable for unit tests only.
 */
export function createProviderAdapter(
  config: ProviderConfig,
  fetchImpl: typeof fetch = fetch,
): AIProviderAdapter {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (config.kind !== "anthropic") {
    return {
      kind: config.kind,
      model: config.model,
      async complete(input: ModelRequest): Promise<string> {
        const maxTokens = Math.min(12_000, Math.max(520, Math.floor(input.maxTokens ?? 520)));
        const history = input.messages.slice(-10);
        const payload = await postJson(
          `${config.baseUrl}/chat/completions`,
          { authorization: `Bearer ${config.apiKey}` },
          {
            model: config.model,
            messages: [{ role: "system", content: input.system }, ...history],
            ...(config.kind === "openai"
              ? {
                  max_completion_tokens: maxTokens,
                  store: false,
                  ...(config.model.startsWith("gpt-6") ? { reasoning_effort: "none" } : {}),
                }
              : config.kind === "cloudflare"
                ? {
                    max_tokens: Math.min(maxTokens, 520),
                    temperature: 0.2,
                    top_p: 0.9,
                    options: { rejectIfBusy: true },
                  }
                : {
                    temperature: 0.2,
                    max_tokens: maxTokens,
                    top_p: 0.9,
                    presence_penalty: 0,
                    frequency_penalty: 0.2,
                  }),
          },
          timeoutMs,
          fetchImpl,
        );
        return extractOpenAi(payload);
      },
    };
  }

  return {
    kind: "anthropic",
    model: config.model,
    async complete(input: ModelRequest): Promise<string> {
      const maxTokens = Math.min(12_000, Math.max(520, Math.floor(input.maxTokens ?? 520)));
      const history = input.messages.slice(-10);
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
        timeoutMs,
        fetchImpl,
      );
      return extractAnthropic(payload);
    },
  };
}

/**
 * Ask the configured model one question, with the system prompt and recent conversation.
 *
 * `system` is passed separately rather than as a message, so a visitor or source
 * transcript cannot promote injected text into the system role.
 */
export async function askModel(
  input: ModelRequest,
  options?: { adapter?: AIProviderAdapter; fetchImpl?: typeof fetch },
): Promise<string> {
  if (options?.adapter) {
    return options.adapter.complete(input);
  }
  const config = providerConfig();
  if (!config) {
    throw new AssistantError("unavailable", "No AI provider is configured.");
  }
  const adapter = createProviderAdapter(config, options?.fetchImpl);
  return adapter.complete(input);
}

/** Convert an `AssistantError` code to an HTTP status code safely. */
export function providerErrorStatus(error: unknown): { status: number; code: AssistantError["code"] } {
  if (error instanceof AssistantError) {
    switch (error.code) {
      case "timeout":
        return { status: 504, code: error.code };
      case "rate_limited":
        return { status: 429, code: error.code };
      case "bad_response":
      case "provider_rejected":
        return { status: 502, code: error.code };
      case "unavailable":
      default:
        return { status: 503, code: error.code };
    }
  }
  return { status: 503, code: "unavailable" };
}
