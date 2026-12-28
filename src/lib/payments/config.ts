/**
 * Provider-independent payment configuration.
 *
 * Disabled by default. Live checkout can only ever turn on when ALL of these
 * hold — checked here, on the server, never from a browser flag:
 *
 *   1. PAYMENTS_ENABLED=1
 *   2. PAYMENTS_PROVIDER names a supported adapter (paystack | flutterwave | mock)
 *   3. The provider's secret key is present and matches the intended mode
 *      (sk_test_/FLWSECK_TEST- = test, sk_live_/FLWSECK- = live)
 *   4. For live keys only: PAYMENTS_LIVE_ENABLED=1 — the owner's explicit
 *      approval switch. A live key on its own never enables live checkout.
 *
 * The `mock` provider is a local sandbox simulator. It is refused in
 * production unless PAYMENTS_ALLOW_MOCK=1 is set deliberately, and even then
 * it is labelled a sandbox everywhere it appears.
 *
 * Legacy names GIVING_PROVIDER_KEY / GIVING_WEBHOOK_SECRET (the pre-018 stub)
 * are still read as fallbacks so an early configuration is not silently lost.
 */

export type PaymentProviderName = "paystack" | "flutterwave" | "mock";
export type PaymentMode = "disabled" | "test" | "live" | "mock";

export interface PaymentConfig {
  mode: PaymentMode;
  provider: PaymentProviderName | null;
  enabled: boolean;
  /** Human-safe explanation for administrators. Never contains a secret. */
  reason: string;
  secretKey: string | null;
  /** Paystack whsec_ signing secret (new header), when configured. */
  webhookSigningSecret: string | null;
  /** Flutterwave verif-hash secret / mock HMAC secret. */
  webhookSecret: string | null;
  publicKey: string | null;
  paymentOptions: string | null;
}

function read(env: Record<string, string | undefined>, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function flag(env: Record<string, string | undefined>, key: string): boolean {
  const value = read(env, key)?.toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

const DISABLED_REASON =
  "No merchant account has been supplied, so online payment is not offered.";

export function paymentConfig(
  env: Record<string, string | undefined> = process.env,
): PaymentConfig {
  const base: PaymentConfig = {
    mode: "disabled",
    provider: null,
    enabled: false,
    reason: DISABLED_REASON,
    secretKey: null,
    webhookSigningSecret: null,
    webhookSecret: null,
    publicKey: null,
    paymentOptions: null,
  };

  if (!flag(env, "PAYMENTS_ENABLED")) return base;

  const providerRaw = read(env, "PAYMENTS_PROVIDER")?.toLowerCase() ?? "";
  if (providerRaw === "mock") {
    const isProduction = env.NODE_ENV === "production";
    if (isProduction && !flag(env, "PAYMENTS_ALLOW_MOCK")) {
      return {
        ...base,
        provider: "mock",
        reason:
          "The sandbox payment simulator is refused in production. Set PAYMENTS_ALLOW_MOCK=1 only for a deliberate, labelled sandbox.",
      };
    }
    return {
      ...base,
      mode: "mock",
      provider: "mock",
      enabled: true,
      reason: "Sandbox payment simulator is active. No real money moves.",
      webhookSecret: read(env, "PAYMENTS_MOCK_WEBHOOK_SECRET") ?? null,
    };
  }

  if (providerRaw !== "paystack" && providerRaw !== "flutterwave") {
    return {
      ...base,
      reason:
        "PAYMENTS_PROVIDER must be paystack, flutterwave or mock. No merchant account has been supplied, so online payment is not offered.",
    };
  }

  const liveApproved = flag(env, "PAYMENTS_LIVE_ENABLED");

  if (providerRaw === "paystack") {
    const secretKey =
      read(env, "PAYSTACK_SECRET_KEY") ?? read(env, "GIVING_PROVIDER_KEY") ?? null;
    const webhookSigningSecret =
      read(env, "PAYSTACK_WEBHOOK_SIGNING_SECRET") ?? read(env, "GIVING_WEBHOOK_SECRET") ?? null;
    const publicKey = read(env, "PAYSTACK_PUBLIC_KEY") ?? null;
    if (!secretKey) return { ...base, provider: "paystack" };
    if (secretKey.startsWith("sk_test_")) {
      return {
        ...base,
        mode: "test",
        provider: "paystack",
        enabled: true,
        reason: "Paystack test mode is configured. Test payments move no real money.",
        secretKey,
        webhookSigningSecret,
        publicKey,
      };
    }
    if (secretKey.startsWith("sk_live_")) {
      if (!liveApproved) {
        return {
          ...base,
          provider: "paystack",
          reason:
            "A live Paystack key is present, but live checkout stays disabled until PAYMENTS_LIVE_ENABLED=1 is set with the church's approval.",
        };
      }
      return {
        ...base,
        mode: "live",
        provider: "paystack",
        enabled: true,
        reason: "Paystack live checkout is enabled.",
        secretKey,
        webhookSigningSecret,
        publicKey,
      };
    }
    return {
      ...base,
      provider: "paystack",
      reason: "PAYSTACK_SECRET_KEY is not a recognised Paystack secret key format.",
    };
  }

  // flutterwave
  const secretKey = read(env, "FLUTTERWAVE_SECRET_KEY") ?? null;
  const webhookSecret = read(env, "FLUTTERWAVE_WEBHOOK_SECRET") ?? null;
  const paymentOptions = read(env, "FLUTTERWAVE_PAYMENT_OPTIONS") ?? null;
  if (!secretKey) return { ...base, provider: "flutterwave" };
  const isTest = secretKey.startsWith("FLWSECK_TEST-");
  const isLive = secretKey.startsWith("FLWSECK-") && !isTest;
  if (!isTest && !isLive) {
    return {
      ...base,
      provider: "flutterwave",
      reason: "FLUTTERWAVE_SECRET_KEY is not a recognised Flutterwave secret key format.",
    };
  }
  if (isLive && !liveApproved) {
    return {
      ...base,
      provider: "flutterwave",
      reason:
        "A live Flutterwave key is present, but live checkout stays disabled until PAYMENTS_LIVE_ENABLED=1 is set with the church's approval.",
    };
  }
  return {
    ...base,
    mode: isLive ? "live" : "test",
    provider: "flutterwave",
    enabled: true,
    reason: isLive
      ? "Flutterwave live checkout is enabled."
      : "Flutterwave test mode is configured. Test payments move no real money.",
    secretKey,
    webhookSecret,
    paymentOptions,
  };
}

/** True when the public site may show a checkout (test mode is labelled). */
export function checkoutAvailable(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return paymentConfig(env).enabled;
}
