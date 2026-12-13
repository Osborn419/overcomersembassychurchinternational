import { CHURCH } from "@/lib/church";

/**
 * The church's WhatsApp contact, as one component.
 *
 * The number is the church's own telephone line, which the church confirmed is
 * also its WhatsApp line — no second number is invented anywhere. The link is
 * `https://wa.me/<international number without + or spaces>`, which WhatsApp's
 * own click-to-chat endpoint understands on phones and on the web.
 *
 * The visible label always includes the human-readable number, so someone
 * reading the page on a desktop without WhatsApp installed still has the number
 * in front of them. `aria-label` spells out the action for a screen reader,
 * because "Chat on WhatsApp" alone does not say who is being messaged.
 */
export function WhatsAppButton({
  variant = "solid",
  size = "md",
  label = "Chat on WhatsApp",
  showNumber = true,
  className = "",
}: {
  variant?: "solid" | "outline";
  size?: "sm" | "md";
  label?: string;
  /** Set false where the number is already spelled out beside the button. */
  showNumber?: boolean;
  className?: string;
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--t-accent)] focus-visible:ring-offset-2";
  const sizes = {
    sm: "px-4 py-2 text-[12.5px]",
    md: "px-5 py-2.5 text-[13px]",
  };
  const variants = {
    // A WhatsApp control should look like one: the brand green is reserved for
    // this link only, so it can never be mistaken for the gold site actions.
    solid:
      "bg-[#25D366] text-[#06281A] hover:bg-[#1FBE5B] shadow-[0_1px_0_rgba(0,0,0,0.06)]",
    outline:
      "border border-[#25D366]/60 text-[color:var(--t-fg)] hover:border-[#25D366] hover:bg-[#25D366]/10",
  } as const;

  return (
    <a
      href={CHURCH.contact.whatsappUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} — the church office on ${CHURCH.contact.whatsapp}`}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      data-whatsapp-link="true"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden
        focusable="false"
      >
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.174.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.174-.297-.019-.458.13-.606.134-.133.347-.347.52-.52.174-.174.232-.298.347-.497.116-.198.058-.372-.03-.52-.087-.149-.66-1.59-.905-2.177-.238-.571-.48-.494-.66-.503l-.56-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.263.489 1.694.625.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.29.173-1.414-.074-.124-.272-.198-.57-.347z" />
        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.23 8.25-8.23 2.2 0 4.27.86 5.83 2.42a8.19 8.19 0 0 1 2.41 5.82c0 4.54-3.7 8.23-8.24 8.23z" />
      </svg>
      <span>{label}</span>
      {showNumber && <span className="font-normal opacity-80">{CHURCH.contact.whatsapp}</span>}
    </a>
  );
}
