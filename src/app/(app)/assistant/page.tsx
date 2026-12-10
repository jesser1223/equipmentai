"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, History, Loader2, Mic, Plus, Send, ShieldCheck, Sparkles, X } from "lucide-react";

type CardLine = { description: string; quantity: number; unit: string; rate: number; amount: number };
type Card = {
  actionId: string;
  title: string;
  rows: { label: string; value: string }[];
  lines?: CardLine[];
  totals?: { subtotal: number; taxLabel: string; tax: number; total: number };
  note?: string;
  currency: string;
};
type Option = { label: string; message?: string; choice?: { field: string; id: string } };
type LinkOut = { label: string; href: string };
type Msg = { id?: string; role: "user" | "assistant"; content: string; card?: Card; options?: Option[]; links?: LinkOut[]; error?: boolean };
type Conversation = { id: string; title: string | null; updatedAt: string; pendingActionId: string | null; messages: Msg[] };

const STARTER_GROUPS: { title: string; items: { label: string; message: string }[] }[] = [
  {
    title: "Ask me",
    items: [
      { label: "What's on this week?", message: "What jobs do I have this week?" },
      { label: "Who owes me money?", message: "Who owes me money?" },
      { label: "Which jobs aren't invoiced yet?", message: "Which jobs haven't been invoiced?" },
      { label: "How did we do this month?", message: "How did we do this month?" },
    ],
  },
  {
    title: "Get it done",
    items: [
      { label: "Book a job", message: "I need to book a job" },
      { label: "Draft a quote", message: "I need to make a quote" },
      { label: "Finish a job", message: "Finish a job" },
      { label: "Invoice a finished job", message: "Invoice a job" },
    ],
  },
];

function money(n: number, currency = "CAD") {
  try {
    return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(n || 0);
  } catch {
    return `$${(n || 0).toFixed(2)}`;
  }
}

function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export default function AssistantPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string>("");
  const [showHistory, setShowHistory] = useState(false);
  const [listening, setListening] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/assistant/conversations");
      if (res.ok) setConversations(await res.json());
    } catch {
      /* the chat still works without the history list */
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  const post = async (url: string, body: Record<string, unknown>) => {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, timeZone: timeZone() }) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 402) {
        setBlocked(data.error || "Your trial or subscription needs attention before you can use the assistant.");
        return null;
      }
      if (!res.ok) return { error: data.error || "Sorry, I couldn't reach the assistant. Please try again." };
      return data;
    } catch {
      return { error: "You seem to be offline. Check your connection and try again." };
    }
  };

  const send = async (text: string, choice?: Option["choice"]) => {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", content: message }]);
    const data = await post("/api/assistant/chat", { message, conversationId, choice });
    setBusy(false);
    if (!data) return;
    if (data.error) {
      setMessages((m) => [...m, { role: "assistant", content: data.error, error: true }]);
      return;
    }
    setConversationId(data.conversationId);
    setPendingActionId(data.pendingActionId || null);
    setMessages((m) => [...m, { role: "assistant", content: data.reply, card: data.card, options: data.options, links: data.links }]);
    loadConversations();
    inputRef.current?.focus();
  };

  const decide = async (actionId: string, decision: "confirm" | "cancel") => {
    if (busy || !conversationId) return;
    setBusy(true);
    setMessages((m) => [...m, { role: "user", content: decision === "confirm" ? "Confirm" : "Cancel" }]);
    const data = await post("/api/assistant/confirm", { actionId, conversationId, decision });
    setBusy(false);
    if (!data) return;
    if (data.error) {
      setMessages((m) => [...m, { role: "assistant", content: data.error, error: true }]);
      return;
    }
    setPendingActionId(data.pendingActionId || null);
    setMessages((m) => [...m, { role: "assistant", content: data.reply, card: data.card, options: data.options, links: data.links }]);
    loadConversations();
  };

  const newChat = () => {
    setConversationId(null);
    setMessages([]);
    setPendingActionId(null);
    setShowHistory(false);
    inputRef.current?.focus();
  };

  const open = (c: Conversation) => {
    setConversationId(c.id);
    setMessages(c.messages || []);
    setPendingActionId(c.pendingActionId);
    setShowHistory(false);
  };

  const voice = () => {
    const Speech = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
    if (!Speech) {
      setMessages((m) => [...m, { role: "assistant", content: "Voice input isn't supported in this browser. Try Chrome, Edge or Safari, or type your request.", error: true }]);
      return;
    }
    const rec = new Speech();
    rec.lang = "en-CA";
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (e: any) => send(e.results[0][0].transcript);
    rec.start();
  };

  const lastIndex = messages.length - 1;

  return (
    <div className="mx-auto flex h-[calc(100dvh-7.5rem)] max-w-6xl gap-4 md:h-[calc(100dvh-8.5rem)]">
      {/* Chat history */}
      <aside
        className={`${showHistory ? "fixed inset-0 z-40 flex bg-background/95 p-4" : "hidden"} w-full flex-col rounded-xl border border-border bg-card lg:static lg:flex lg:w-64 lg:shrink-0 lg:bg-card lg:p-0`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border p-3">
          <button onClick={newChat} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground hover:opacity-90">
            <Plus className="h-4 w-4" /> New chat
          </button>
          <button onClick={() => setShowHistory(false)} className="rounded-lg p-2 hover:bg-foreground/5 lg:hidden" aria-label="Close history">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {conversations.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">Your past chats will appear here.</p>}
          {conversations.map((c) => (
            <button
              key={c.id}
              onClick={() => open(c)}
              className={`block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-foreground/5 ${c.id === conversationId ? "bg-accent/10 text-accent" : ""}`}
            >
              {c.title || "Conversation"}
            </button>
          ))}
        </div>
      </aside>

      {/* Conversation */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold leading-tight">AI Assistant</h1>
              <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> Uses only your records and saved rates. Nothing is saved until you confirm.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-1">
            <button onClick={() => setShowHistory(true)} className="rounded-lg border border-border p-2 hover:bg-foreground/5 lg:hidden" aria-label="Chat history">
              <History className="h-4 w-4" />
            </button>
            <button onClick={newChat} className="rounded-lg border border-border p-2 hover:bg-foreground/5 lg:hidden" aria-label="New chat">
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-3 py-4 sm:px-5">
          {blocked && (
            <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm">
              <p className="font-medium">{blocked}</p>
              <Link href="/billing" className="mt-2 inline-flex items-center gap-1 text-accent hover:underline">
                Go to Billing <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}

          {!messages.length && !blocked && (
            <div className="mx-auto flex max-w-lg flex-col items-center py-6 text-center sm:py-10">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-semibold">Hi! How can I help?</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Type the way you&rsquo;d text the office, like &ldquo;book Sarah Thursday with the digger&rdquo; or &ldquo;who owes me money?&rdquo;. I&rsquo;ll always show you a preview before I save anything.
              </p>
              <div className="mt-6 grid w-full grid-cols-1 gap-5 text-left sm:grid-cols-2">
                {STARTER_GROUPS.map((g) => (
                  <div key={g.title}>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g.title}</div>
                    <div className="space-y-2">
                      {g.items.map((s) => (
                        <button key={s.label} onClick={() => send(s.message)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5 text-left text-sm hover:border-accent/50 hover:bg-accent/5">
                          {s.label}
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => (
            <div key={m.id || i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[92%] space-y-2 sm:max-w-[80%] ${m.role === "user" ? "items-end" : ""}`}>
                <div
                  className={`whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    m.role === "user"
                      ? "rounded-br-md bg-accent text-accent-foreground"
                      : m.error
                        ? "rounded-bl-md border border-danger/30 bg-danger/10 text-danger"
                        : "rounded-bl-md bg-foreground/5"
                  }`}
                >
                  {m.content}
                </div>

                {m.card && (
                  <ActionCard
                    card={m.card}
                    active={m.card.actionId === pendingActionId}
                    busy={busy}
                    onConfirm={() => decide(m.card!.actionId, "confirm")}
                    onCancel={() => decide(m.card!.actionId, "cancel")}
                  />
                )}

                {m.links && m.links.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {m.links.map((l) => (
                      <Link key={l.href + l.label} href={l.href} className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-xs hover:border-accent/50 hover:text-accent">
                        {l.label} <ArrowRight className="h-3 w-3" />
                      </Link>
                    ))}
                  </div>
                )}

                {m.options && m.options.length > 0 && i === lastIndex && !busy && (
                  <div className="flex flex-wrap gap-2">
                    {m.options.map((o) => (
                      <button
                        key={o.label}
                        onClick={() => send(o.message || o.label, o.choice)}
                        className="rounded-full border border-accent/40 bg-accent/5 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/15"
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {busy && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Thinking…
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex items-end gap-2 border-t border-border p-3"
        >
          <textarea
            ref={inputRef}
            value={input}
            rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={pendingActionId ? "Reply yes to save, or tell me what to change…" : "Ask or tell EquipmentAI what to do…"}
            className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
            aria-label="Message"
          />
          <button
            type="button"
            onClick={voice}
            className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-border hover:bg-foreground/5 ${listening ? "border-accent text-accent" : ""}`}
            aria-label="Speak your request"
            title="Speak your request"
          >
            <Mic className="h-4 w-4" />
          </button>
          <button
            disabled={busy || !input.trim()}
            className="flex h-[42px] shrink-0 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-foreground hover:opacity-90 disabled:opacity-40"
            aria-label="Send"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </section>
    </div>
  );
}

function ActionCard({ card, active, busy, onConfirm, onCancel }: { card: Card; active: boolean; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className={`overflow-hidden rounded-xl border ${active ? "border-accent/50" : "border-border opacity-80"} bg-background`}>
      <div className="flex items-center justify-between gap-2 border-b border-border bg-accent/5 px-4 py-2.5">
        <span className="text-sm font-semibold">{card.title}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${active ? "bg-warning/15 text-warning" : "bg-foreground/10 text-muted-foreground"}`}>
          {active ? "Waiting for you" : "Closed"}
        </span>
      </div>
      <dl className="divide-y divide-border px-4 text-sm">
        {card.rows.map((r) => (
          <div key={r.label} className="flex justify-between gap-4 py-2">
            <dt className="shrink-0 text-muted-foreground">{r.label}</dt>
            <dd className="text-right font-medium">{r.value}</dd>
          </div>
        ))}
      </dl>
      {card.lines && card.lines.length > 0 && (
        <div className="border-t border-border px-4 py-2 text-sm">
          {card.lines.map((l, i) => (
            <div key={i} className="flex justify-between gap-4 py-1">
              <span className="min-w-0">
                {l.description}
                <span className="block text-xs text-muted-foreground">
                  {l.quantity} {l.quantity === 1 ? l.unit.replace(/s$/, "") : l.unit} × {money(l.rate, card.currency)}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{money(l.amount, card.currency)}</span>
            </div>
          ))}
          {card.totals && (
            <div className="mt-2 space-y-1 border-t border-border pt-2 tabular-nums">
              <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>{money(card.totals.subtotal, card.currency)}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>{card.totals.taxLabel}</span><span>{money(card.totals.tax, card.currency)}</span></div>
              <div className="flex justify-between text-base font-semibold"><span>Total</span><span>{money(card.totals.total, card.currency)}</span></div>
            </div>
          )}
        </div>
      )}
      {card.note && <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">{card.note}</p>}
      {active && (
        <div className="flex gap-2 border-t border-border p-3">
          <button onClick={onConfirm} disabled={busy} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground hover:opacity-90 disabled:opacity-50">
            <CheckCircle2 className="h-4 w-4" /> Confirm and save
          </button>
          <button onClick={onCancel} disabled={busy} className="rounded-lg border border-border px-4 py-2.5 text-sm hover:bg-foreground/5 disabled:opacity-50">
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
