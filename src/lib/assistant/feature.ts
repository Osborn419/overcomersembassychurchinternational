export function isPublicAssistantEnabled(): boolean {
  return (
    process.env.OECI_PUBLIC_ASSISTANT_ENABLED?.trim() === "1" &&
    process.env.OECI_ASSISTANT_PROVIDER?.trim().toLowerCase() === "cloudflare" &&
    process.env.OECI_AI_PROVIDER_TERMS_APPROVED?.trim() === "1" &&
    process.env.OECI_FREE_TIER_CONFIRMED?.trim() === "1"
  );
}
