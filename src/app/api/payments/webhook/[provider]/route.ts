import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { defaultPaymentService } from "@/lib/payments/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/payments/webhook/[provider]
 *
 * Authenticated webhook entry point. The raw body is read as text BEFORE any
 * parsing (signatures cover the exact bytes). The service verifies the
 * provider signature constant-time, deduplicates on the provider event id,
 * then re-verifies the transaction with the provider API before applying
 * anything. Responses: 401 bad signature, 500 retryable verification
 * failure, 200 everything else (including duplicates — acknowledged, once).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  const service = defaultPaymentService();

  if (!service.config.enabled || service.config.provider !== provider) {
    return NextResponse.json({ received: false }, { status: 503 });
  }

  const rawBody = await request.text();
  if (rawBody.length > 512_000) {
    return NextResponse.json({ received: false }, { status: 413 });
  }

  try {
    const result = await service.processWebhook(rawBody, request.headers);
    return NextResponse.json(
      { received: result.httpStatus < 400, outcome: result.outcome },
      { status: result.httpStatus },
    );
  } catch {
    // Record the failure shape without payload contents, then ask for retry.
    await q(
      `INSERT INTO activity_log (actor_id, actor_email, action, entity_type, summary)
       VALUES (NULL, NULL, 'payment.webhook_error', 'payment_webhook_event', $1)`,
      [`Webhook processing failed for ${provider}`],
    ).catch(() => undefined);
    return NextResponse.json({ received: false }, { status: 500 });
  }
}
