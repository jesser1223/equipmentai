"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, Sparkles } from "lucide-react";

type Step = { done: boolean; title: string; text: string; href: string; cta: string };

/** A short checklist for new companies. Hidden once the basics are set up. */
export function GettingStarted() {
  const [steps, setSteps] = useState<Step[] | null>(null);

  useEffect(() => {
    const count = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : [])).then((d) => (Array.isArray(d) ? d.length : 0)).catch(() => -1);
    Promise.all([count("/api/equipment"), count("/api/customers"), count("/api/jobs"), count("/api/quotes")]).then(([eq, cu, jo, qu]) => {
      if ([eq, cu, jo, qu].some((n) => n < 0)) return;
      setSteps([
        { done: eq > 0, title: "Add your machines", text: "Enter each machine with its hourly rate.", href: "/equipment", cta: "Add equipment" },
        { done: cu > 0, title: "Add a customer", text: "Who you quote, schedule and invoice.", href: "/customers", cta: "Add customer" },
        { done: qu > 0 || jo > 0, title: "Quote or book your first job", text: "Or just ask the AI assistant.", href: "/assistant", cta: "Ask the assistant" },
      ]);
    });
  }, []);

  if (!steps || steps.every((s) => s.done)) return null;
  const done = steps.filter((s) => s.done).length;

  return (
    <section className="rounded-xl border border-accent/30 bg-accent/5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Get set up in a few minutes</h2>
          <p className="text-sm text-muted-foreground">{done} of {steps.length} done</p>
        </div>
        <Link href="/assistant" className="flex items-center gap-1.5 text-sm font-medium text-accent hover:underline">
          <Sparkles className="h-4 w-4" /> Try the AI assistant
        </Link>
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.title} className={`rounded-lg border border-border bg-card p-3 ${s.done ? "opacity-70" : ""}`}>
            <div className="flex items-center gap-2 text-sm font-medium">
              {s.done ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Circle className="h-4 w-4 text-muted-foreground" />}
              {s.title}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{s.text}</p>
            {!s.done && <Link href={s.href} className="mt-2 inline-block text-xs font-medium text-accent hover:underline">{s.cta} →</Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}
