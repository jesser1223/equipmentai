"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, FlaskConical, Loader2, Sparkles, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Step = { done: boolean; title: string; text: string; href: string; cta: string };

const HIDE_KEY = "setup-guide-hidden";

/**
 * First-day guide for new companies: a short checklist with progress, plus a one-click
 * "try it with sample data" so the app isn't empty while they look around.
 * When sample data is loaded, a banner says so and offers to remove it.
 */
export function GettingStarted() {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [hasSample, setHasSample] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState<"" | "add" | "remove">("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(localStorage.getItem(HIDE_KEY) === "1");
    const list = (url: string) => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([list("/api/equipment"), list("/api/customers"), list("/api/jobs"), list("/api/quotes"), list("/api/invoices"), list("/api/settings"), list("/api/sample-data")]).then(
      ([eq, cu, jo, qu, inv, org, sample]) => {
        if (![eq, cu, jo, qu, inv].every(Array.isArray)) return;
        setHasSample(!!sample?.hasSample);
        setSteps([
          { done: !!(org?.logoUrl || org?.address || org?.phone), title: "Add your company details", text: "Logo, address and tax number for your invoices.", href: "/settings", cta: "Open settings" },
          { done: eq.length > 0, title: "Add your machines", text: "Each machine with its hourly rate.", href: "/equipment", cta: "Add equipment" },
          { done: cu.length > 0, title: "Add a customer", text: "Who you quote, book and bill.", href: "/customers", cta: "Add customer" },
          { done: jo.length > 0 || qu.length > 0, title: "Book or quote a job", text: "Or just tell the assistant.", href: "/assistant", cta: "Ask the assistant" },
          { done: inv.some((i: any) => i.status !== "Draft"), title: "Send your first invoice", text: "Finish a job and bill it in two clicks.", href: "/invoices", cta: "Open invoices" },
        ]);
      },
    );
  }, []);

  const run = async (kind: "add" | "remove") => {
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

  if (!steps) return null;

  if (hasSample) {
    return (
      <>
        <section className="flex flex-col gap-3 rounded-xl border border-accent/40 bg-accent/10 p-4 sm:flex-row sm:items-center">
          <FlaskConical className="h-5 w-5 shrink-0 text-accent" />
          <div className="flex-1 text-sm">
            <span className="font-semibold">You&rsquo;re looking at sample data.</span>{" "}
            <span className="text-muted">Click around, try the assistant, open an invoice. Remove it when you&rsquo;re ready to add your own.</span>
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
          onConfirm={() => run("remove")}
          onClose={() => setConfirmRemove(false)}
        />
      </>
    );
  }

  const done = steps.filter((s) => s.done).length;
  if (done === steps.length || hidden) return null;

  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Get set up</h2>
          <p className="text-sm text-muted-foreground">{done} of {steps.length} done · about 10 minutes</p>
        </div>
        <div className="flex items-center gap-2">
          {done <= 1 && (
            <button onClick={() => run("add")} disabled={!!busy} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-foreground/5 disabled:opacity-50">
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
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((s, i) => (
          <li key={s.title} className={`rounded-lg border border-border p-3 ${s.done ? "bg-foreground/[0.02]" : ""}`}>
            <div className="flex items-center gap-2 text-sm font-medium">
              {s.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" /> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />}
              <span className={s.done ? "text-muted line-through decoration-foreground/20" : ""}>{i + 1}. {s.title}</span>
            </div>
            {!s.done && (
              <>
                <p className="mt-1 text-xs text-muted-foreground">{s.text}</p>
                <Link href={s.href} className="mt-2 inline-block text-xs font-semibold text-accent hover:underline">{s.cta} →</Link>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
