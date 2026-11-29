"use client";

import * as React from "react";
import Link from "next/link";
import { X, Send, Sparkles, Loader2, ArrowUpRight, Bot, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  links?: { label: string; href: string }[];
}

const QUICK_PROMPTS = [
  "What should I do this week?",
  "Explain my biggest gap",
  "Is my plan realistic?",
  "Suggest a project to close my top gap",
];

let msgSequence = 0;
function nextMessageId(prefix: string): string {
  msgSequence += 1;
  return `${prefix}-${msgSequence}`;
}

export function MentorDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [messages, setMessages] = React.useState<ChatMsg[]>([]);
  const [input, setInput] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const loadedRef = React.useRef(false);
  const endRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    fetch("/api/chat/history")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.messages && Array.isArray(data.messages)) {
          setMessages(
            data.messages.map(
              (m: {
                id: string;
                role: "user" | "assistant";
                content: string;
                meta?: { links?: { label: string; href: string }[] };
              }) => ({
                id: m.id,
                role: m.role,
                content: m.content,
                links: m.meta?.links,
              })
            )
          );
        }
      })
      .catch(() => {});
  }, [open]);

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function sendPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMsg = {
      id: nextMessageId("u"),
      role: "user",
      content: trimmed,
    };
    const assistantId = nextMessageId("a");
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: "assistant", content: "" },
    ]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => null);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content:
                    errData?.error?.message ??
                    "Mentor is warming up. Please try again in a moment.",
                }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const chunks: string[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        chunks.push(chunk);
        const fullText = chunks.join("");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: fullText } : m
          )
        );
      }

      const finalResponse = chunks.join("");
      const actionLinks = extractInAppLinks(finalResponse);
      if (actionLinks.length > 0) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, links: actionLinks } : m
          )
        );
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content:
                  "Could not reach the mentor right now. Check your current week tasks in the Roadmap tab.",
              }
            : m
        )
      );
    } finally {
      setLoading(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        aria-label="AI Career Mentor"
        className="flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--card)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)]/10 text-[var(--primary)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">PathFinder Mentor</h2>
              <p className="text-xs text-[var(--muted-foreground)]">
                Grounded in your skills, gaps & roadmap
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
            aria-label="Close mentor drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--muted)]/40 p-4 text-center">
              <Bot className="mx-auto h-7 w-7 text-[var(--primary)]" />
              <p className="mt-2 text-sm font-medium">
                Ask anything about your career path
              </p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                I know your profile, assessed scores, skill gaps, and active
                roadmap tasks.
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={cn(
                "flex gap-2.5",
                msg.role === "user" ? "justify-end" : "justify-start"
              )}
            >
              {msg.role === "assistant" && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/10 text-[var(--primary)]">
                  <Bot className="h-4 w-4" />
                </div>
              )}
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                  msg.role === "user"
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "border border-[var(--border)] bg-[var(--muted)]/60 text-[var(--foreground)]"
                )}
              >
                <div className="whitespace-pre-wrap">
                  {msg.content ? (
                    renderInlineMarkdown(msg.content)
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Thinking with your profile…
                    </span>
                  )}
                </div>
                {msg.links && msg.links.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[var(--border)]/60 pt-2">
                    {msg.links.map((l) => (
                      <Link
                        key={l.href}
                        href={l.href}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--card)] px-2.5 py-1 text-xs font-medium text-[var(--primary)] hover:underline"
                      >
                        <span>{l.label}</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              {msg.role === "user" && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--muted)] text-[var(--muted-foreground)]">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <div className="border-t border-[var(--border)] p-4">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={loading}
                onClick={() => sendPrompt(qp)}
                className="rounded-full border border-[var(--border)] bg-[var(--muted)]/60 px-2.5 py-1 text-xs text-[var(--foreground)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] transition-colors cursor-pointer disabled:opacity-50"
              >
                {qp}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="flex gap-2"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your roadmap, gaps, or projects…"
              aria-label="Message AI mentor"
              disabled={loading}
            />
            <Button
              type="submit"
              size="icon"
              disabled={loading || !input.trim()}
              aria-label="Send message"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </form>
        </div>
      </aside>
    </div>
  );
}

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function extractInAppLinks(text: string): { label: string; href: string }[] {
  const lower = text.toLowerCase();
  const links: { label: string; href: string }[] = [];
  if (/week\s+\d+|roadmap/.test(lower)) {
    links.push({ label: "Open Roadmap", href: "/roadmap" });
  }
  if (/gap|readiness/.test(lower)) {
    links.push({ label: "View Skill Gaps", href: "/gaps" });
  }
  if (/project|portfolio/.test(lower)) {
    links.push({ label: "Explore Projects", href: "/projects" });
  }
  if (/assess|quiz/.test(lower)) {
    links.push({ label: "Take Assessment", href: "/assessment" });
  }
  if (/interview|resume/.test(lower)) {
    links.push({ label: "Interview Prep", href: "/opportunities" });
  }
  return links.slice(0, 3);
}
