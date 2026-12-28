import { defaultPaymentService } from "@/lib/payments/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Mock sandbox checkout page. Exists only while the mock provider is the
 * active configuration (dev/test); the service refuses sandbox completion
 * for any other provider. The buttons POST to the completion route, which
 * drives the same verified-outcome path a real provider success drives.
 */
export async function GET(request: Request) {
  const service = defaultPaymentService();
  if (service.config.provider !== "mock" || !service.config.enabled) {
    return new Response("Sandbox payments are not active on this site.", { status: 404 });
  }
  const reference = new URL(request.url).searchParams.get("reference") ?? "";
  if (!/^OECI-PAY-[0-9]{8}-[0-9a-f]{16,64}$/.test(reference)) {
    return new Response("Missing or invalid payment reference.", { status: 400 });
  }
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>OECI sandbox checkout (test mode)</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:system-ui,sans-serif;background:#111827;color:#f9fafb;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
.card{background:#1f2937;border:1px solid #374151;border-radius:16px;padding:28px;max-width:420px;width:92%}
button{width:100%;padding:12px;border-radius:10px;border:0;font-weight:600;cursor:pointer;margin-top:10px}
.ok{background:#16a34a;color:#fff}.bad{background:#374151;color:#f9fafb}</style></head>
<body><main class="card">
<p style="letter-spacing:.15em;font-size:11px;color:#fbbf24">SANDBOX — NO REAL PAYMENT</p>
<h1 style="font-size:20px;margin:8px 0">Overcomers Embassy (test checkout)</h1>
<p style="color:#d1d5db;font-size:14px">Reference ${reference}. Choose the simulated result:</p>
<form method="post" action="/api/payments/mock/complete">
<input type="hidden" name="reference" value="${reference}">
<button class="ok" name="result" value="succeeded">Approve payment (test)</button>
<button class="bad" name="result" value="failed">Fail payment (test)</button>
<button class="bad" name="result" value="cancelled">Cancel (test)</button>
</form></main></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
