/**
 * Unit and route-level tests for the modular server-side AI provider adapter
 * and the public assistant route handler.
 *
 * All provider calls use an injected mock `fetch` — zero paid API calls, zero
 * real secrets, zero fabricated responses in production code.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  askModel,
  AssistantError,
  createProviderAdapter,
  providerErrorStatus,
  providerConfig,
  providerStatus,
  resolveTimeoutMs,
} from "./provider";
import { isPublicAssistantEnabled } from "./feature";
import { guard } from "./policy";
import { rateLimit, resetRateLimit } from "../ratelimit";

const ROOT = process.cwd();

test("resolveTimeoutMs defaults to 22s and clamps bounds safely", () => {
  const saved = process.env.OECI_AI_TIMEOUT_MS;
  try {
    delete process.env.OECI_AI_TIMEOUT_MS;
    assert.equal(resolveTimeoutMs(), 22_000);
    process.env.OECI_AI_TIMEOUT_MS = "100";
    assert.equal(resolveTimeoutMs(), 5_000);
    process.env.OECI_AI_TIMEOUT_MS = "999999";
    assert.equal(resolveTimeoutMs(), 60_000);
    process.env.OECI_AI_TIMEOUT_MS = "15000";
    assert.equal(resolveTimeoutMs(), 15_000);
  } finally {
    if (saved === undefined) delete process.env.OECI_AI_TIMEOUT_MS;
    else process.env.OECI_AI_TIMEOUT_MS = saved;
  }
});

test("OpenAI-compatible adapter sends system role separately and extracts text", async () => {
  let capturedUrl = "";
  let capturedBody: Record<string, unknown> = {};
  const adapter = createProviderAdapter(
    {
      kind: "openai",
      apiKey: "test-key-never-logged",
      model: "gpt-6-luna",
      baseUrl: "https://mock.invalid/v1",
      timeoutMs: 10_000,
    },
    (async (url, init) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "Sunday service starts at 8:20 AM." } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch,
  );

  const text = await adapter.complete({
    system: "Use only published facts.",
    messages: [{ role: "user", content: "What time is Sunday service?" }],
  });

  assert.equal(capturedUrl, "https://mock.invalid/v1/chat/completions");
  assert.equal((capturedBody.messages as { role: string }[])[0]?.role, "system");
  assert.equal(capturedBody.max_completion_tokens, 520);
  assert.equal(capturedBody.reasoning_effort, "none");
  assert.equal(capturedBody.store, false);
  assert.equal("max_tokens" in capturedBody, false);
  assert.equal(text, "Sunday service starts at 8:20 AM.");
});

test("a configured paid API key is ignored unless its provider is explicitly selected", () => {
  const saved = { ...process.env };
  process.env.OPENAI_API_KEY = "sk-test-never-selected";
  delete process.env.OECI_ASSISTANT_PROVIDER;
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  try {
    assert.equal(providerConfig(), null);
    assert.equal(providerStatus().configured, false);
  } finally {
    process.env = saved;
  }
});

test("Cloudflare provider config requires explicit selection and server-only credentials", () => {
  const saved = { ...process.env };
  for (const key of [
    "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY",
    "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_MODEL",
    "OECI_ASSISTANT_PROVIDER",
  ]) delete process.env[key];
  process.env.OECI_ASSISTANT_PROVIDER = "cloudflare";
  process.env.CLOUDFLARE_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
  process.env.CLOUDFLARE_API_TOKEN = "cf-test-secret-never-returned";
  try {
    const config = providerConfig();
    assert.equal(config?.kind, "cloudflare");
    assert.equal(config?.model, "@cf/google/gemma-4-26b-a4b-it");
    assert.equal(
      config?.baseUrl,
      "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1",
    );
    const status = providerStatus();
    assert.equal(status.configured, true);
    assert.equal(status.provider, "cloudflare");
    assert.doesNotMatch(JSON.stringify(status), /cf-test-secret/);
  } finally {
    process.env = saved;
  }
});

test("Cloudflare chat completions use the account endpoint, bounded output and rejectIfBusy", async () => {
  let capturedUrl = "";
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};
  const adapter = createProviderAdapter(
    {
      kind: "cloudflare",
      apiKey: "cf-test-token",
      model: "@cf/google/gemma-4-26b-a4b-it",
      baseUrl: "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1",
      timeoutMs: 10_000,
    },
    (async (url, init) => {
      capturedUrl = String(url);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "Sunday service is at 8:20 AM." } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch,
  );
  const answer = await adapter.complete({
    system: "Use only published OECI facts.",
    messages: [{ role: "user", content: "What time is service?" }],
    maxTokens: 9000,
  });
  assert.equal(
    capturedUrl,
    "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions",
  );
  assert.equal(capturedHeaders.authorization, "Bearer cf-test-token");
  assert.equal(capturedBody.max_tokens, 520);
  assert.deepEqual(capturedBody.options, { rejectIfBusy: true });
  assert.equal(answer, "Sunday service is at 8:20 AM.");
});

test("Cloudflare Free-plan quota exhaustion is returned as a stop, not a paid fallback", async () => {
  const adapter = createProviderAdapter(
    {
      kind: "cloudflare",
      apiKey: "cf-test-token",
      model: "@cf/google/gemma-4-26b-a4b-it",
      baseUrl: "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1",
    },
    (async () => new Response(
      JSON.stringify({ success: false, errors: [{ code: 3036, message: "daily free allocation used" }] }),
      { status: 429 },
    )) as typeof fetch,
  );
  await assert.rejects(
    () => adapter.complete({ system: "s", messages: [{ role: "user", content: "q" }] }),
    (err: unknown) => err instanceof AssistantError && err.code === "rate_limited",
  );
});

test("Gemini provider config uses the free-tier Flash-Lite model and OpenAI-compatible endpoint", () => {
  const saved = { ...process.env };
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  process.env.GEMINI_API_KEY = "gemini-test-key-not-a-real-secret";
  process.env.OECI_ASSISTANT_PROVIDER = "gemini";
  delete process.env.GEMINI_MODEL;
  delete process.env.GEMINI_BASE_URL;
  try {
    const config = providerConfig();
    assert.equal(config?.kind, "gemini");
    assert.equal(config?.model, "gemini-3.5-flash-lite");
    assert.equal(config?.baseUrl, "https://generativelanguage.googleapis.com/v1beta/openai");
    const status = providerStatus();
    assert.equal(status.configured, true);
    assert.equal(status.provider, "gemini");
    assert.doesNotMatch(JSON.stringify(status), /gemini-test-key/);
  } finally {
    process.env = saved;
  }
});

test("Gemini uses the OpenAI-compatible transport without exposing its key", async () => {
  let capturedUrl = "";
  let capturedAuthorization = "";
  const adapter = createProviderAdapter(
    {
      kind: "gemini",
      apiKey: "gemini-test-secret",
      model: "gemini-3.5-flash-lite",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      timeoutMs: 10_000,
    },
    (async (url, init) => {
      capturedUrl = String(url);
      capturedAuthorization = String((init?.headers as Record<string, string>)?.authorization ?? "");
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "Sunday service is at 8:20 AM." } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch,
  );
  const answer = await adapter.complete({
    system: "Use only published OECI facts.",
    messages: [{ role: "user", content: "What time is service?" }],
  });
  assert.equal(capturedUrl, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(capturedAuthorization, "Bearer gemini-test-secret");
  assert.equal(answer, "Sunday service is at 8:20 AM.");
});

test("Anthropic adapter sends system separately and extracts text blocks", async () => {
  let capturedUrl = "";
  let capturedHeaders: Record<string, string> = {};
  const adapter = createProviderAdapter(
    {
      kind: "anthropic",
      apiKey: "ant-test-key",
      model: "claude-3-5-haiku-latest",
      baseUrl: "https://mock.invalid",
      timeoutMs: 10_000,
    },
    (async (url, init) => {
      capturedUrl = String(url);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({ content: [{ type: "text", text: "Visit /services for times." }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch,
  );

  const text = await adapter.complete({
    system: "Facts only.",
    messages: [{ role: "user", content: "Services?" }],
  });

  assert.equal(capturedUrl, "https://mock.invalid/v1/messages");
  assert.equal(capturedHeaders["anthropic-version"], "2023-06-01");
  assert.equal(text, "Visit /services for times.");
});

test("provider classifies timeout, 429, rejected (without leaking key), and bad JSON", async () => {
  const secret = "sk-super-secret-value";
  const makeAdapter = (fn: typeof fetch) =>
    createProviderAdapter(
      { kind: "openai", apiKey: secret, model: "m", baseUrl: "https://mock.invalid/v1" },
      fn,
    );

  // Timeout
  await assert.rejects(
    () =>
      makeAdapter((async () => {
        const err = new Error("timed out");
        err.name = "TimeoutError";
        throw err;
      }) as typeof fetch).complete({ system: "s", messages: [{ role: "user", content: "q" }] }),
    (err: unknown) => err instanceof AssistantError && err.code === "timeout",
  );

  // Rate limited (429)
  await assert.rejects(
    () =>
      makeAdapter((async () => new Response("rate limit", { status: 429 })) as typeof fetch).complete({
        system: "s",
        messages: [{ role: "user", content: "q" }],
      }),
    (err: unknown) => err instanceof AssistantError && err.code === "rate_limited",
  );

  // Provider rejected (must NOT echo response body or secret)
  await assert.rejects(
    () =>
      makeAdapter(
        (async () => new Response(`invalid key ${secret}`, { status: 401 })) as typeof fetch,
      ).complete({ system: "s", messages: [{ role: "user", content: "q" }] }),
    (err: unknown) => {
      assert.ok(err instanceof AssistantError);
      assert.equal(err.code, "provider_rejected");
      assert.equal(err.message.includes(secret), false);
      return true;
    },
  );

  // Empty response -> bad_response
  await assert.rejects(
    () =>
      makeAdapter(
        (async () => new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 })) as typeof fetch,
      ).complete({ system: "s", messages: [{ role: "user", content: "q" }] }),
    (err: unknown) => err instanceof AssistantError && err.code === "bad_response",
  );

  assert.equal(providerErrorStatus(new AssistantError("timeout", "t")).status, 504);
  assert.equal(providerErrorStatus(new AssistantError("rate_limited", "r")).status, 429);
  assert.equal(providerErrorStatus(new AssistantError("provider_rejected", "p")).status, 502);
  assert.equal(providerErrorStatus(new AssistantError("bad_response", "b")).status, 502);
  assert.equal(providerErrorStatus(new AssistantError("unavailable", "u")).status, 503);
});

test("askModel throws unavailable when no provider key is configured", async () => {
  const saved = { ...process.env };
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.OECI_ASSISTANT_PROVIDER;
  try {
    assert.equal(providerStatus().configured, false);
    await assert.rejects(
      () => askModel({ system: "s", messages: [{ role: "user", content: "hi" }] }),
      (err: unknown) => err instanceof AssistantError && err.code === "unavailable",
    );
  } finally {
    process.env = saved;
  }
});

test("assistant route enforces disabled flag, unconfigured 503, refusal, rate limits and error mapping", () => {
  const saved = { ...process.env };
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.OECI_ASSISTANT_PROVIDER;
  delete process.env.OECI_PUBLIC_ASSISTANT_ENABLED;
  delete process.env.OECI_AI_PROVIDER_TERMS_APPROVED;
  delete process.env.OECI_FREE_TIER_CONFIRMED;
  resetRateLimit("assistant:test-client");

  try {
    // Flag off by default
    assert.equal(isPublicAssistantEnabled(), false);

    // A public feature flag alone is insufficient. It also requires explicit
    // provider selection, provider-terms approval, and Free-plan confirmation.
    process.env.OECI_PUBLIC_ASSISTANT_ENABLED = "1";
    assert.equal(isPublicAssistantEnabled(), false);
    process.env.OECI_ASSISTANT_PROVIDER = "cloudflare";
    process.env.OECI_AI_PROVIDER_TERMS_APPROVED = "1";
    process.env.OECI_FREE_TIER_CONFIRMED = "1";
    assert.equal(isPublicAssistantEnabled(), true);
    assert.equal(providerStatus().configured, false);

    // Privacy refusal works deterministically without a provider
    assert.equal(guard("Give me the quiz answer key").action, "refuse");

    // Rate limiting kicks in after 12 requests
    let allowed = true;
    for (let i = 0; i < 12; i++) {
      assert.equal(rateLimit("assistant:test-client", 12, 300).allowed, true);
    }
    allowed = rateLimit("assistant:test-client", 12, 300).allowed;
    assert.equal(allowed, false);

    // Route wires every guard, status code, and error mapping
    const route = readFileSync(join(ROOT, "src/app/api/assistant/route.ts"), "utf8");
    assert.match(route, /isPublicAssistantEnabled\(\)/);
    assert.match(route, /status: "disabled"/);
    assert.match(route, /status: "unconfigured"/);
    assert.match(route, /status: 429/);
    assert.match(route, /status: 503/);
    assert.match(route, /providerErrorStatus\(error\)/);
  } finally {
    resetRateLimit("assistant:test-client");
    process.env = saved;
  }
});
