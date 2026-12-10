"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, ChevronUp, FlaskConical, Loader2, PartyPopper, Sparkles, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { nextStep, setupSteps, type SetupStatus } from "@/lib/setup";

/** "open" (full guide), "collapsed" (one slim line) or "hidden" (gone for good). */
const VIEW_KEY = "setup-guide-view";
const DONE_KEY = "setup-guide-finished-seen";

/**
 * First-day guide. Every step is checked against the company's real records (sample data never counts),
 * says exactly what's still missing, and its button opens the right form directly.
 */
export function GettingStarted() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [view, setView] = useState<"open" | "collapsed" | "hidden">("open");
  const [finishedSeen, setFinishedSeen] = useState(true);
  const [busy, setBusy] = useState<"" | "add" | "remove">("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    fetch("/api/setup-status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setStatus(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Anyone who hid the first version of the guide stays hidden.
    const saved = localStorage.getItem(VIEW_KEY) || (localStorage.getItem("setup-guide-hidden") === "1" ? "hidden" : null);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved === "collapsed" || saved === "hidden") setView(saved);
    setFinishedSeen(localStorage.getItem(DONE_KEY) === "1");
    load();
    // Coming back from Settings or another tab: refresh the ticks.
    const onFocus = () => document.visibilityState === "visible" && load();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load]);

  const pick = (v: "open" | "collapsed" | "hidden") => { setView(v); localStorage.setItem(VIEW_KEY, v); };

  const sample = async (kind: "add" | "remove") => {
    setBusy(kind);
    setError("");
    try {
      const res = await fetch("/api/sample-data", { method: kind === "add" ? "POST" : "DELETE" });
      if (!res.ok) throw new Error();
      window.location.reload();
    } catch {
      setError(kind === "add" ? "Couldn't add the sample data. Please try again." : "Couldn't remove the sample data. Please try again.");
      setBusy("");
    }
  };

  if (!status) return null;
  const steps = setupSteps(status);
  const done = steps.filter((s) => s.done).length;
  const next = nextStep(steps);
  const nothingYet = done === 0 || (done === 1 && steps[0].done && status.machines.count === 0 && status.customers === 0);

  const sampleBanner = status.hasSample && (
    <>
      <section className="flex flex-col gap-3 rounded-xl border border-accent/40 bg-accent/10 p-4 sm:flex-row sm:items-center">
        <FlaskConical className="h-5 w-5 shrink-0 text-accent" />
        <div className="flex-1 text-sm">
          <span className="font-semibold">You&rsquo;re looking at sample data.</span>{" "}
          <span className="text-muted">Click around and try the assistant. Anything you add yourself is kept when you remove it.</span>
          {error && <div className="mt-1 text-danger">{error}</div>}
        </div>
        <button onClick={() => setConfirmRemove(true)} disabled={!!busy} className="shrink-0 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-foreground/5 disabled:opacity-50">
          {busy === "remove" ? "Removing…" : "Remove sample data"}
        </button>
      </section>
      <ConfirmDialog
        open={confirmRemove}
        title="Remove the sample data?"
        description="This deletes only the sample customers, machines, jobs, quotes and invoices. Anything you added yourself stays."
        confirmLabel="Remove sample data"
        loading={busy === "remove"}
        onConfirm={() => sample("remove")}
        onClose={() => setConfirmRemove(false)}
      />
    </>
  );

  // Everything done: say so once, then get out of the way.
  if (!next) {
    if (finishedSeen || view === "hidden") return sampleBanner || null;
    return (
      <div className="space-y-4">
        {sampleBanner}
        <section className="flex items-center gap-3 rounded-xl border border-success/30 bg-success/10 p-4">
          <PartyPopper className="h-5 w-5 shrink-0 text-success" />
          <div className="flex-1 text-sm">
            <span className="font-semibold">You&rsquo;re all set up.</span>{" "}
            <span className="text-muted">Machines, customers, jobs and invoices are all working. Ask the assistant whenever you need a hand.</span>
          </div>
          <button onClick={() => { localStorage.setItem(DONE_KEY, "1"); setFinishedSeen(true); }} className="rounded-lg p-2 text-muted hover:bg-foreground/5" aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </section>
      </div>
    );
  }

  if (view === "hidden") return sampleBanner || null;

  const bar = (
    <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
      <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${(done / steps.length) * 100}%` }} />
    </div>
  );

  if (view === "collapsed") {
    return (
      <div className="space-y-4">
        {sampleBanner}
        <section className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-semibold">Setup {done} of {steps.length}</span>
              <span className="truncate text-muted">· Next: {next.title}</span>
            </div>
            <div className="mt-2 max-w-xs">{bar}</div>
          </div>
          <Link href={next.action.href} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-foreground hover:opacity-90">{next.action.label}</Link>
          <button onClick={() => pick("open")} className="rounded-lg p-1.5 text-muted hover:bg-foreground/5" aria-label="Show the setup guide" title="Show all steps"><ChevronDown className="h-4 w-4" /></button>
          <button onClick={() => pick("hidden")} className="rounded-lg p-1.5 text-muted hover:bg-foreground/5" aria-label="Don't show the setup guide again" title="Don't show again"><X className="h-4 w-4" /></button>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {sampleBanner}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
          <div>
            <h2 className="font-semibold">{status.hasSample ? "Set up your own business" : "Get set up"}</h2>
            <p className="text-sm text-muted-foreground">
              {done} of {steps.length} done
              {done < 2 ? " · about 10 minutes" : ""}
              {status.hasSample ? " · sample data isn't counted" : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {nothingYet && !status.hasSample && (
              <button onClick={() => sample("add")} disabled={!!busy} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-foreground/5 disabled:opacity-50" title="Fill the app with example jobs and invoices to look around. Remove it in one click.">
                {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
                {busy === "add" ? "Adding sample data…" : "Look around with sample data"}
              </button>
            )}
            <button onClick={() => pick("collapsed")} className="rounded-lg p-2 text-muted hover:bg-foreground/5" aria-label="Collapse the setup guide" title="Collapse">
              <ChevronUp className="h-4 w-4" />
            </button>
          </div>
        </div>
        {error && !status.hasSample && <p className="px-4 pt-2 text-sm text-danger sm:px-5">{error}</p>}
        <div className="px-4 pt-3 sm:px-5">{bar}</div>

        <ol className="mt-3 divide-y divide-border border-t border-border">
          {steps.map((s, i) => {
            const isNext = s.id === next.id;
            return (
              <li key={s.id} className={`flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5 ${isNext ? "bg-accent/[0.06]" : ""}`}>
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      s.done ? "bg-success text-white" : isNext ? "bg-accent text-accent-foreground" : "border border-border text-muted"
                    }`}
                    aria-label={s.done ? "Done" : `Step ${i + 1}`}
                  >
                    {s.done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                  </span>
                  <div className="min-w-0">
                    <div className={`text-sm font-semibold ${s.done ? "text-muted" : ""}`}>{s.title}</div>
                    <p className="mt-0.5 text-sm text-muted">{s.detail}</p>
                    {!s.done && s.missing && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {s.missing.map((m) => (
                          <span key={m} className="rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium text-muted">{m}</span>
                        ))}
                      </div>
                    )}
                    {s.done && s.missing && s.id === "company" && (
                      <p className="mt-1 text-xs text-muted-foreground">Optional: {s.missing.join(", ")}.</p>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 pl-9 sm:pl-0">
                  {isNext && s.alt && (
                    <Link href={s.alt.href} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-accent hover:bg-accent/10">
                      <Sparkles className="h-4 w-4" /> {s.alt.label}
                    </Link>
                  )}
                  {s.done ? (
                    <Link href={s.action.href} className="rounded-lg px-3 py-1.5 text-xs font-medium text-muted hover:bg-foreground/5 hover:text-foreground">{s.action.label}</Link>
                  ) : (
                    <Link
                      href={s.action.href}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold ${isNext ? "bg-accent text-accent-foreground hover:opacity-90" : "border border-border hover:bg-foreground/5"}`}
                    >
                      {s.action.label} {isNext && <ArrowRight className="h-4 w-4" />}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
