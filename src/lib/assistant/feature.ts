export function isPublicAssistantEnabled(): boolean {
  return process.env.OECI_PUBLIC_ASSISTANT_ENABLED?.trim() === "1";
}