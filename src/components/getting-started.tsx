"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, FlaskConical, ListChecks, Loader2, Sparkles, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { nextStep, setupSteps, type SetupStatus } from "@/lib/setup";

const HIDE_KEY = "setup-guide-hidden";
/** A one-person company said "just me" to the crew step. */
const CREW_SKIP_KEY = "setup-crew-skipped";
/** The guide tells the header button whether it's hidden and how far along setup is; the button asks it to come back. */
const STATE_EVENT = "setup-guide-state";
const SHOW_EVENT = "setup-guide-show";
type GuideState = { hidden: boolean; done: number; total: number; finished: boolean };

/** Dashboard header button: shown only while the guide is hidden and setup isn't finished. */
export function SetupGuideButton() {
  const [state, setState] = useState<GuideState | null>(null);
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<GuideState>).detail);
    window.addEventListener(STATE_EVENT, on);
    window.dispatchEvent(new Event("setup-guide-ask"));
    return () => window.removeEventListener(STATE_EVENT, on);
  }, []);
  if (!state || !state.hidden || state.finished) return null;
  return (
    <button
      onClick={() => window.dispatchEvent(new Event(SHOW_EVENT))}
      className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-foreground/5"
      title="Show the setup guide again"
    >
      <ListChecks className="h-4 w-4 text-accent" />
      Setup guide
      <span className="rounded-full bg-foreground/[0.07] px-1.5 text-xs font-semibold tabular-nums text-muted">{state.done}/{state.total}</span>
    </button>
  );
}

/**
 * First-day guide: six cards. Every step is checked against the company's real records
 * (sample data never counts), and its link opens the right form directly.
 */
export function GettingStarted() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [hidden, setHidden] = useState(false);
  const [crewSkipped, setCrewSkipped] = useState(false);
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
    // Also honours "don't show again" from the version before this one.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(localStorage.getItem(HIDE_KEY) === "1" || localStorage.getItem("setup-guide-view") === "hidden");
    setCrewSkipped(localStorage.getItem(CREW_SKIP_KEY) === "1");
    load();
    // Coming back from Settings or another tab: refresh the ticks.
    const onFocus = () => document.visibilityState === "visible" && load();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    // The header button brings it back.
    const onShow = () => {
      localStorage.removeItem(HIDE_KEY);
      localStorage.removeItem("setup-guide-view");
      setHidden(false);
    };
    window.addEventListener(SHOW_EVENT, onShow);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener(SHOW_EVENT, onShow);
    };
  }, [load]);

  // Keep the header button in step: hidden or not, and how many steps are done.
  useEffect(() => {
    if (!status) return;
    const steps = setupSteps({ ...status, crewSkipped });
    const done = steps.filter((s) => s.done).length;
    const detail: GuideState = { hidden, done, total: steps.length, finished: done === steps.length };
    const send = () => window.dispatchEvent(new CustomEvent(STATE_EVENT, { detail }));
    send();
    window.addEventListener("setup-guide-ask", send);
    return () => window.removeEventListener("setup-guide-ask", send);
  }, [status, hidden, crewSkipped]);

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
  const steps = setupSteps({ ...status, crewSkipped });
  const done = steps.filter((s) => s.done).length;
  const next = nextStep(steps);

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

  if (!next || hidden) return sampleBanner || null;

  return (
    <div className="space-y-4">
      {sampleBanner}
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Get set up</h2>
            <p className="text-sm text-muted-foreground">
              {done} of {steps.length} done{done < 2 ? " · about 10 minutes" : ""}
              {status.hasSample ? " · sample data isn't counted" : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {done <= 1 && !status.hasSample && (
              <button onClick={() => sample("add")} disabled={!!busy} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-foreground/5 disabled:opacity-50">
                {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
                {busy === "add" ? "Adding sample data…" : "Try it with sample data"}
              </button>
            )}
            <Link href="/assistant" className="hidden items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground hover:opacity-90 sm:flex">
              <Sparkles className="h-4 w-4" /> Ask the assistant
            </Link>
            <button onClick={() => { localStorage.setItem(HIDE_KEY, "1"); setHidden(true); }} className="rounded-lg p-2 text-muted hover:bg-foreground/5" aria-label="Hide the setup guide" title="Hide">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {error && !status.hasSample && <p className="mt-2 text-sm text-danger">{error}</p>}
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>

        <ol className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {steps.map((s, i) => {
            const isNext = s.id === next.id;
            return (
              <li
                key={s.id}
                className={`flex flex-col rounded-lg border p-3.5 ${
                  isNext ? "border-accent/60 bg-accent/[0.05]" : s.done ? "border-border bg-foreground/[0.02]" : "border-border"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      s.done ? "bg-success text-white" : isNext ? "bg-accent text-accent-foreground" : "border border-border text-muted-foreground"
                    }`}
                    aria-label={s.done ? "Done" : `Step ${i + 1}`}
                  >
                    {s.done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={`text-sm font-medium ${s.done ? "text-muted" : ""}`}>{s.title}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {s.detail}
                  {!s.done && s.missing && <> Missing: {s.missing.join(", ")}.</>}
                </p>
                {!s.done && (
                  <div className="mt-auto flex flex-wrap items-center gap-x-3 pt-2.5">
                    <Link href={s.action.href} className="text-xs font-semibold text-accent hover:underline">
                      {s.action.label} →
                    </Link>
                    {s.skippable && (
                      <button
                        onClick={() => { localStorage.setItem(CREW_SKIP_KEY, "1"); setCrewSkipped(true); }}
                        className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                        title="No employees? Skip this step. You can add people any time from Employees."
                      >
                        Just me
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
