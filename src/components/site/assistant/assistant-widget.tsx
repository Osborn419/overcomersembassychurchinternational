"use client";

/**
 * The OECI AI Church Assistant, as a visitor meets it.
 *
 * Design notes
 *   • A launcher, not a takeover: one gold control in the bottom-right corner,
 *     labelled on desktop and icon-only on phones, so it never covers the page.
 *   • A dialog, not a page: Escape closes it, focus goes to the question box, and
 *     closing returns focus to the launcher. It is reachable with a keyboard and
 *     announced as a modal dialog.
 *   • Honest states. If the API reports no provider key, the panel says so and
 *     offers the church's phone, WhatsApp and email. It never shows invented text.
 *   • Nothing is stored on the device: the conversation lives in React state for
 *     the life of the tab.
 */

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { LogoMark } from "@/components/brand/logo";
import { CHURCH } from "@/lib/church";

type AssistantLink = { label: string; href: string; note?: string };

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  links?: AssistantLink[];
  tone?: "normal" | "notice" | "refusal";
};

type Status = "idle" | "ready" | "sending" | "disabled" | "unconfigured" | "unavailable";

const WELCOME =
  "Hello and welcome to Overcomers Embassy Church International. I'm the OECI AI Church Assistant. " +
  "I can help with service times, directions, our programmes, giving, the Teaching Academy, member sign-in and finding your way around this website.";

const FALLBACK_STARTERS = [
  "What time is Sunday service?",
  "Where is the church located?",
  "How do I give with MTN Mobile Money?",
  "How do I register as a member?",
];

let counter = 0;
const nextId = () => `m${++counter}`;

export function AssistantWidget() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [messages, setMessages] = useState<Message[]>([]);
  const [starters, setStarters] = useState<string[]>(FALLBACK_STARTERS);
  const [draft, setDraft] = useState("");
  const [safeUseAcknowledged, setSafeUseAcknowledged] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /* The launcher steps aside while the page is moving, then comes back when the
     reading stops — which is when it is useful. Without this, a fixed button on a
     phone sits permanently on top of a line of text. */
  const [pageMoving, setPageMoving] = useState(false);

  const panelId = useId();
  const titleId = useId();
  const launcherRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const openPanel = useCallback(() => {
    if (status === "unavailable") setStatus("idle");
    setOpen(true);
  }, [status]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      setPageMoving(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setPageMoving(false), 650);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Load the feature status once, so the panel can be honest before the visitor
  // types: configured, or not.
  useEffect(() => {
    if (!open || status !== "idle") return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/assistant", {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(8_000),
        });
        if (!response.ok) throw new Error("Cannot check assistant availability");
        const data = (await response.json()) as {
          enabled?: boolean;
          configured?: boolean;
          starterQuestions?: string[];
        };
        if (cancelled) return;
        if (Array.isArray(data.starterQuestions) && data.starterQuestions.length) {
          setStarters(data.starterQuestions.slice(0, 4));
        }
        if (data.enabled === false) {
          setStatus("disabled");
        } else if (data.enabled === true && typeof data.configured === "boolean") {
          setStatus(data.configured ? "ready" : "unconfigured");
        } else {
          setStatus("unavailable");
        }
      } catch {
        if (!cancelled) setStatus("unavailable");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, status]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (
      open &&
      status === "ready" &&
      safeUseAcknowledged &&
      document.activeElement === closeRef.current
    ) {
      inputRef.current?.focus();
    }
  }, [open, status, safeUseAcknowledged]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  const send = useCallback(
    async (question: string) => {
      const text = question.trim().slice(0, 600);
      if (!text || status !== "ready" || !safeUseAcknowledged) return;

      const history = [...messages, { id: nextId(), role: "user" as const, text }];
      setMessages(history);
      setDraft("");
      setNotice(null);
      setStatus("sending");

      try {
        const response = await fetch("/api/assistant", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            messages: history
              .filter((message) => message.tone !== "notice")
              .slice(-10)
              .map((message) => ({ role: message.role, content: message.text })),
          }),
        });
        const data = (await response.json()) as {
          status?: string;
          answer?: string;
          message?: string;
          links?: AssistantLink[];
          retryAfterSeconds?: number;
          refused?: string;
        };

        if (response.ok && data.status === "ok" && data.answer) {
          const reply: Message = {
            id: nextId(),
            role: "assistant",
            text: data.answer,
            links: data.links,
            tone: data.refused
              ? "refusal"
              : data.answer.startsWith("I can't") || data.answer.startsWith("I want to be careful")
                ? "refusal"
                : "normal",
          };

          // A refused message can contain personal or sensitive details. Do not
          // keep that prompt in the in-memory history or send it again later.
          setMessages(data.refused ? [reply] : (current) => [...current, reply]);
          setStatus("ready");
          return;
        }

        if (response.status === 429) {
          setNotice(
            `That is a lot of questions in a short time. Please wait ${data.retryAfterSeconds ?? 60} seconds and try again, or contact the church office.`,
          );
          setStatus("ready");
          return;
        }

        if (data.status === "disabled") {
          setStatus("disabled");
          return;
        }

        if (data.status === "unconfigured") {
          setStatus("unconfigured");
          return;
        }

        // includes 503 from the provider: no fabricated answer, just honesty
        setMessages((current) => [
          ...current,
          {
            id: nextId(),
            role: "assistant",
            tone: "notice",
            text:
              data.message ??
              "The assistant could not answer just now. Please contact the church office and a person will help you.",
          },
        ]);
        setStatus("unavailable");
      } catch {
        setMessages((current) => [
          ...current,
          {
            id: nextId(),
            role: "assistant",
            tone: "notice",
            text:
              `I could not reach the assistant — your connection or the service may be down. Please contact the church office on ${CHURCH.contact.phone} and a person will answer.`,
          },
        ]);
        setStatus("unavailable");
      }
    },
    [messages, safeUseAcknowledged, status],
  );

  const busy = status === "sending";
  const conversationStarted = messages.length > 0;

  return (
    <>
      {/* Launcher */}
      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPanel())}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close the OECI AI Church Assistant" : "Open the OECI AI Church Assistant"}
        className={[
          /* A 48 px circle on a phone — the smallest thing that still covers only a
             corner — and the labelled pill from the small breakpoint up. */
          "fixed right-4 z-40 flex items-center justify-center rounded-full text-[13px] font-semibold",
          "bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] h-12 w-12",
          "sm:bottom-6 sm:right-6 sm:h-auto sm:w-auto sm:gap-2 sm:px-5 sm:py-3",
          "bg-[color:var(--color-gold)] text-[color:var(--color-ink)]",
          "shadow-[0_14px_36px_-14px_rgba(9,16,32,0.65)] ring-1 ring-black/10",
          "transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none",
          "hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[color:var(--t-accent)]",
          open ? "opacity-0 pointer-events-none" : "opacity-100",
          !open && pageMoving ? "max-sm:pointer-events-none max-sm:translate-y-3 max-sm:opacity-0" : "",
        ].join(" ")}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden focusable="false">
          <path
            d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8A2.5 2.5 0 0 1 17.5 16H12l-4.6 3.6A.75.75 0 0 1 6.2 19v-3.1A2.5 2.5 0 0 1 4 13.5v-8Z"
            fill="currentColor"
          />
          <circle cx="9" cy="9.6" r="1.15" fill="var(--color-gold)" />
          <circle cx="12.5" cy="9.6" r="1.15" fill="var(--color-gold)" />
          <circle cx="16" cy="9.6" r="1.15" fill="var(--color-gold)" />
        </svg>
        <span className="hidden sm:inline">Church Assistant</span>
      </button>

      {/* Panel */}
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className={[
            "fixed z-50 flex flex-col overflow-hidden bg-[color:var(--t-surface)] text-[color:var(--t-fg)]",
            "inset-x-0 bottom-0 top-14 rounded-t-2xl border-t border-[color:var(--t-rule)] shadow-2xl",
            "sm:inset-auto sm:bottom-24 sm:right-6 sm:top-auto sm:h-[min(640px,calc(100vh-8rem))] sm:w-[400px] sm:rounded-2xl sm:border",
          ].join(" ")}
        >
          <header className="relative isolate flex items-start gap-3 bg-[color:var(--t-band)] px-5 py-4 text-band-fg">
            <span className="mt-0.5 text-[color:var(--color-gold)]">
              <LogoMark size={30} decorative />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="font-display text-[15px] leading-tight tracking-[0.01em]">
                OECI AI Church Assistant
              </h2>
              <p className="mt-0.5 text-[11.5px] leading-snug text-band-muted">
                {status === "ready" || busy ? "Answers from the church’s published information" : "Website help and church contact details"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                launcherRef.current?.focus();
              }}
              className="-mr-1 rounded-full p-2 text-band-muted transition-colors hover:bg-band-fg/10 hover:text-band-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-gold)]"
              ref={closeRef}
              aria-label="Close the assistant"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden focusable="false">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </header>

          <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
            {(status === "ready" || busy) && <Bubble role="assistant">{WELCOME}</Bubble>}
            {status === "idle" && (
              <p role="status" className="text-[12px] text-muted">Checking assistant availability…</p>
            )}

            {status === "disabled" && (
              <>
                <Card tone="warn" title="The assistant is turned off">
                  Automated answers are turned off. Please contact the church office.
                </Card>
                <SupportBlock />
              </>
            )}

            {status === "unconfigured" && (
              <>
                <Card tone="warn" title="The assistant is not switched on yet">
                  Automated answers are not available here. You can ask the church office for help instead.
                </Card>
                <SupportBlock />
              </>
            )}

            {status === "unavailable" && !conversationStarted && (
              <>
                <Card tone="warn" title="The assistant cannot be reached">
                  The service is not responding. Please use the church office below.
                </Card>
                <SupportBlock />
              </>
            )}

            {messages.map((message) => (
              <div key={message.id} className="mt-3">
                <Bubble role={message.role} tone={message.tone}>
                  {message.text}
                </Bubble>
                {message.links && message.links.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {message.links.map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setOpen(false)}
                        className="inline-flex items-center gap-1 rounded-full border border-[color:var(--t-rule)] bg-[color:var(--t-subtle)] px-3 py-1.5 text-[12px] font-semibold text-[color:var(--t-fg)] transition-colors hover:border-[color:var(--t-accent)]"
                      >
                        {link.label}
                        <span aria-hidden>→</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {!conversationStarted && status === "ready" && safeUseAcknowledged && (
              <div className="mt-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--t-muted)]">
                  Try asking
                </p>
                <div className="mt-2 flex flex-col gap-2">
                  {starters.map((question) => (
                    <button
                      key={question}
                      type="button"
                      onClick={() => send(question)}
                      className="rounded-xl border border-[color:var(--t-rule)] bg-[color:var(--t-subtle)] px-3 py-2 text-left text-[12.5px] leading-snug text-[color:var(--t-fg-soft)] transition-colors hover:border-[color:var(--t-accent)] hover:text-[color:var(--t-fg)]"
                    >
                      {question}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {busy && (
              <p className="mt-3 flex items-center gap-2 text-[12px] text-[color:var(--t-muted)]" role="status">
                <span className="inline-flex gap-1" aria-hidden>
                  <Dot delay="0ms" />
                  <Dot delay="150ms" />
                  <Dot delay="300ms" />
                </span>
                Checking the church&rsquo;s published information…
              </p>
            )}

            {notice && (
              <Card tone="warn" title="Please slow down">
                {notice}
              </Card>
            )}
          </div>

          <div className="border-t border-[color:var(--t-rule)] bg-[color:var(--t-surface)] px-4 pb-3 pt-3">
            {(status === "ready" || busy) && !safeUseAcknowledged && (
              <div className="mb-3 rounded-xl border border-[color:var(--t-rule)] bg-[color:var(--t-subtle)] p-3">
                <p className="text-[11.5px] leading-relaxed text-[color:var(--t-fg-soft)]">
                  <span className="font-semibold text-[color:var(--t-fg)]">Before you chat:</span>{" "}
                  This is an AI helper, not a private message to a pastor. Do not enter personal or
                  sensitive information about yourself or anyone else.
                </p>
                <p className="mt-2 text-[11px] leading-relaxed text-[color:var(--t-muted)]">
                  Questions and recent chat context are sent to the AI provider configured by the church.
                  Do not share names, contact details, home or school details, payment information,
                  passwords, PINs, OTPs, private prayer matters or health details. Young visitors should
                  speak with a parent, guardian or trusted adult about personal matters.{" "}
                  <Link href="/legal/privacy#ai-assistant" className="font-semibold underline underline-offset-2 hover:text-[color:var(--t-fg)]">
                    Read the AI privacy notice
                  </Link>.
                </p>
                <button
                  type="button"
                  onClick={() => setSafeUseAcknowledged(true)}
                  disabled={busy}
                  className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-full bg-[color:var(--color-gold)] px-4 py-2 text-[12px] font-semibold text-[color:var(--color-ink)] transition-opacity disabled:opacity-50"
                >
                  I understand — continue to chat
                </button>
              </div>
            )}
            {(status === "ready" || busy) && safeUseAcknowledged && (
              <div className="mb-2 flex items-center justify-between gap-3 text-[10.5px] leading-relaxed text-[color:var(--t-muted)]">
                <span>Safe-use notice acknowledged. Do not enter personal or sensitive information.</span>
                <Link href="/legal/privacy#ai-assistant" className="shrink-0 font-semibold underline underline-offset-2">
                  Privacy notice
                </Link>
              </div>
            )}
            {(status === "ready" || busy) && safeUseAcknowledged && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void send(draft);
                }}
                className="flex items-end gap-2"
              >
                <label className="sr-only" htmlFor={`${panelId}-input`}>
                  Your question for the OECI AI Church Assistant
                </label>
                <textarea
                  id={`${panelId}-input`}
                  ref={inputRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value.slice(0, 600))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void send(draft);
                    }
                  }}
                  rows={1}
                  placeholder="Ask about services, directions, giving…"
                  disabled={busy}
                  className="max-h-24 min-h-[42px] flex-1 resize-none rounded-xl border border-[color:var(--t-rule)] bg-[color:var(--t-canvas)] px-3 py-2.5 text-[13px] text-[color:var(--t-fg)] placeholder:text-[color:var(--t-muted)] focus:border-[color:var(--t-accent)] focus:outline-none focus:ring-1 focus:ring-[color:var(--t-accent)] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={busy || !draft.trim()}
                  className="inline-flex h-[42px] w-[42px] items-center justify-center rounded-xl bg-[color:var(--color-gold)] text-[color:var(--color-ink)] transition-opacity disabled:opacity-40"
                  aria-label="Send question"
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden focusable="false">
                    <path d="M4 12l15-7-5.2 15-2.6-6.2L4 12Z" fill="currentColor" />
                  </svg>
                </button>
              </form>
            )}

            {(status === "ready" || busy) && !safeUseAcknowledged && (
              <p className="mb-2 text-[11px] leading-relaxed text-[color:var(--t-muted)]">
                Tick the acknowledgement above to enable questions and suggested topics.
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[color:var(--t-muted)]">
              <a
                href={CHURCH.contact.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[color:var(--t-fg-soft)] underline decoration-[color:var(--t-accent)] underline-offset-2"
              >
                <span aria-hidden>●</span> Talk to a person on WhatsApp
              </a>
              <a href={`tel:${CHURCH.contact.phoneDial}`} className="underline underline-offset-2 hover:text-[color:var(--t-fg)]">
                {CHURCH.contact.phone}
              </a>
              <Link href="/help#assistant" className="underline underline-offset-2 hover:text-[color:var(--t-fg)]">
                Help Centre
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * The human channel, shown whenever the assistant cannot answer.
 *
 * Not a fallback message: the church's real number, a WhatsApp button that opens
 * the official line, the email address, and the written guide.
 */
function SupportBlock() {
  return (
    <div className="mt-3 rounded-xl border border-[color:var(--t-rule)] bg-[color:var(--t-subtle)] p-3.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--color-gold-deep)]">
        Talk to the church office
      </p>
      <a
        href={CHURCH.contact.whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-4 py-2.5 text-[13px] font-semibold text-[#06281A] transition-colors hover:bg-[#1FBE5B]"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden focusable="false">
          <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.2 1.2-1.7 1.2-.5.1-1 .1-1.7-.1a10 10 0 0 1-3.9-2.5 9 9 0 0 1-1.8-2.9c-.2-.6-.2-1.2 0-1.6.2-.4.9-1 1.2-1.1.3-.1.6-.1.9.5l.7 1.6c.1.3 0 .5-.2.7l-.4.5c-.1.2-.2.4 0 .7.3.5.7 1 1.2 1.4.4.3.8.5 1.1.6.3.1.5 0 .7-.2l.5-.6c.2-.2.4-.2.6-.1l1.6.8c.4.2.5.4.4.8Z" />
        </svg>
        WhatsApp the office
      </a>
      <div className="mt-2.5 flex flex-col gap-1 text-[12.5px]">
        <a href={`tel:${CHURCH.contact.phoneDial}`} className="font-semibold text-[color:var(--t-fg)] underline underline-offset-2">
          {CHURCH.contact.phone}
        </a>
        <a
          href={`mailto:${CHURCH.contact.email}`}
          className="break-all text-[color:var(--t-fg-soft)] underline underline-offset-2"
        >
          {CHURCH.contact.email}
        </a>
        <Link href="/help#assistant" className="text-[color:var(--t-muted)] underline underline-offset-2">
          Read the written guides in the Help Centre
        </Link>
      </div>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-[color:var(--t-muted)]"
      style={{ animationDelay: delay, animationDuration: "900ms" }}
    />
  );
}

function Bubble({
  role,
  tone = "normal",
  children,
}: {
  role: "user" | "assistant";
  tone?: "normal" | "notice" | "refusal";
  children: React.ReactNode;
}) {
  if (role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-[color:var(--color-gold)]/18 px-3.5 py-2.5 text-[13px] leading-relaxed text-[color:var(--t-fg)] ring-1 ring-[color:var(--color-gold)]/35">
          {children}
        </p>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <span
        aria-hidden
        className={[
          "mt-1 h-6 w-[3px] shrink-0 rounded-full",
          tone === "refusal" ? "bg-[color:var(--t-warn-bd)]" : "bg-[color:var(--color-gold)]",
        ].join(" ")}
      />
      <p className="whitespace-pre-line text-[13px] leading-relaxed text-[color:var(--t-fg-soft)]">{children}</p>
    </div>
  );
}

function Card({ tone, title, children }: { tone: "warn" | "info"; title: string; children: React.ReactNode }) {
  return (
    <div
      className={[
        "mt-3 rounded-xl border px-3.5 py-3 text-[12px] leading-relaxed",
        tone === "warn"
          ? "border-[color:var(--t-warn-bd)] bg-[color:var(--t-warn-bg)] text-[color:var(--t-warn-fg)]"
          : "border-[color:var(--t-rule)] bg-[color:var(--t-subtle)] text-[color:var(--t-fg-soft)]",
      ].join(" ")}
    >
      <p className="mb-1 font-semibold">{title}</p>
      {children}
    </div>
  );
}
