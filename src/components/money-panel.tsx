"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, FileText } from "lucide-react";

type Month = { key: string; label: string; invoiced: number; collected: number };
export type Money = {
  currency: string;
  months: Month[];
  thisMonth: Month;
  lastMonth: Month;
  lastMonthSoFar?: { invoiced: number; collected: number };
  owed: number;
  overdue: number;
  drafts: { count: number; total: number };
};

export function fmtMoney(n: number, currency = "CAD", cents = false) {
  try {
    return new Intl.NumberFormat("en-CA", { style: "currency", currency, maximumFractionDigits: cents ? 2 : 0, minimumFractionDigits: cents ? 2 : 0 }).format(n || 0);
  } catch {
    return `$${Math.round(n || 0).toLocaleString()}`;
  }
}

function Change({ now, before, label }: { now: number; before: number; label: string }) {
  if (!before && !now) return <span className="text-xs text-muted-foreground">Nothing yet this month</span>;
  if (!before) return <span className="text-xs text-muted-foreground">First month with {label}</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${up ? "text-success" : "text-muted"}`}>
      <Icon className="h-3.5 w-3.5" />
      {Math.abs(pct)}% vs same time last month
    </span>
  );
}

/** Rounds a chart's top value up to a friendly number (1, 2, 2.5, 5 × 10ⁿ). */
function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const s of [1, 2, 2.5, 5, 10]) if (s * p >= v) return s * p;
  return 10 * p;
}

function shortMoney(n: number) {
  if (n >= 1000000) return `$${(n / 1000000).toFixed(n % 1000000 ? 1 : 0)}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(n % 1000 ? 1 : 0)}k`;
  return `$${n}`;
}

const SERIES = [
  { key: "invoiced" as const, label: "Invoiced", color: "var(--series-1)" },
  { key: "collected" as const, label: "Collected", color: "var(--series-2)" },
];

function MonthsChart({ months, currency }: { months: Month[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceMax(Math.max(...months.flatMap((m) => [m.invoiced, m.collected])));
  const ticks = [top, top / 2, 0];
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Last six months</h3>
        <div className="flex items-center gap-3 text-xs text-muted">
          {SERIES.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </span>
          ))}
        </div>
      </div>
      <div className="relative flex h-44 gap-2" aria-hidden>
        <div className="flex w-9 shrink-0 flex-col justify-between pb-5 text-right text-[10px] tabular-nums text-muted-foreground">
          {ticks.map((t) => <span key={t} className="-translate-y-1.5">{shortMoney(t)}</span>)}
        </div>
        <div className="relative flex flex-1 flex-col">
          <div className="pointer-events-none absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between">
            {ticks.map((t) => <div key={t} className={`border-t ${t === 0 ? "border-foreground/25" : "border-dashed border-foreground/10"}`} />)}
          </div>
          <div className="relative flex flex-1 items-end">
            {months.map((m, i) => (
              <div
                key={m.key}
                className="relative flex h-full flex-1 cursor-default items-end justify-center gap-[2px]"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                {hover === i && <div className="absolute inset-0 rounded-md bg-foreground/[0.04]" />}
                {SERIES.map((s) => (
                  <div
                    key={s.key}
                    className="relative w-[28%] max-w-6 rounded-t-[4px] transition-opacity"
                    style={{ height: `${(m[s.key] / top) * 100}%`, minHeight: m[s.key] > 0 ? 2 : 0, background: s.color, opacity: hover === null || hover === i ? 1 : 0.45 }}
                  />
                ))}
                {hover === i && (
                  <div className={`absolute bottom-full z-10 mb-1 w-40 rounded-lg border border-border bg-card p-2.5 text-xs shadow-lg ${i > 3 ? "right-0" : i < 2 ? "left-0" : "left-1/2 -translate-x-1/2"}`}>
                    <div className="mb-1 font-semibold">{m.label}</div>
                    {SERIES.map((s) => (
                      <div key={s.key} className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-muted"><span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}</span>
                        <span className="font-medium tabular-nums">{fmtMoney(m[s.key], currency)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="flex h-5 items-end">
            {months.map((m, i) => (
              <div key={m.key} className={`flex-1 text-center text-[11px] ${i === months.length - 1 ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{m.label}</div>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>Invoiced and collected by month</caption>
        <thead><tr><th>Month</th><th>Invoiced</th><th>Collected</th></tr></thead>
        <tbody>{months.map((m) => <tr key={m.key}><td>{m.label}</td><td>{fmtMoney(m.invoiced, currency)}</td><td>{fmtMoney(m.collected, currency)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export function MoneyPanel({ money }: { money: Money | null }) {
  if (!money) return <div className="h-[280px] animate-pulse rounded-xl border border-border bg-card" />;
  const { thisMonth, currency } = money;
  const lastMonth = money.lastMonthSoFar || money.lastMonth;
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="grid grid-cols-1 divide-y divide-border border-b border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0 lg:grid-cols-1 lg:divide-x-0 lg:divide-y lg:border-b-0 lg:border-r">
          <div className="p-5">
            <p className="text-xs font-medium text-muted-foreground">Invoiced this month</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{fmtMoney(thisMonth.invoiced, currency)}</p>
            <div className="mt-1"><Change now={thisMonth.invoiced} before={lastMonth.invoiced} label="invoices" /></div>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-muted-foreground">Collected this month</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{fmtMoney(thisMonth.collected, currency)}</p>
            <div className="mt-1"><Change now={thisMonth.collected} before={lastMonth.collected} label="payments" /></div>
          </div>
          <Link href="/invoices" className="group block p-5 hover:bg-foreground/[0.02]">
            <p className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              Owed to you <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
            </p>
            <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{fmtMoney(money.owed, currency)}</p>
            {money.overdue > 0 ? (
              <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-danger">
                <AlertTriangle className="h-3.5 w-3.5" /> {fmtMoney(money.overdue, currency)} overdue
              </span>
            ) : (
              <span className="mt-1 block text-xs text-muted-foreground">{money.owed > 0 ? "Nothing overdue" : "All paid up"}</span>
            )}
          </Link>
        </div>
        <div className="flex flex-col p-5">
          <MonthsChart months={money.months} currency={currency} />
          {money.drafts.count > 0 && (
            <Link href="/invoices" className="mt-4 flex items-center gap-2 rounded-lg bg-accent/10 px-3 py-2 text-sm hover:bg-accent/15">
              <FileText className="h-4 w-4 shrink-0 text-accent" />
              <span className="flex-1">
                <span className="font-medium">{money.drafts.count} draft invoice{money.drafts.count === 1 ? "" : "s"}</span> worth {fmtMoney(money.drafts.total, currency)} {money.drafts.count === 1 ? "is" : "are"} ready to send
              </span>
              <span className="text-xs font-medium text-accent">Review</span>
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

type FleetRow = { id: string; name: string; unitNumber: string; status: string; hours: number; earned: number; idle: boolean };

/** What each machine earned this month (finished jobs × agreed rate), and which ones are sitting idle. */
export function FleetEarnings({ fleet, currency }: { fleet: FleetRow[] | null; currency: string }) {
  if (!fleet) return <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />;
  if (!fleet.length) return null;
  const top = Math.max(...fleet.map((f) => f.earned), 1);
  const idle = fleet.filter((f) => f.idle).length;
  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold">Machine earnings this month</h2>
          <p className="text-xs text-muted-foreground">From finished jobs at each job&rsquo;s rate{idle ? ` · ${idle} idle for 30 days` : ""}</p>
        </div>
        <Link href="/utilization" className="text-sm font-medium text-accent hover:underline">Utilization</Link>
      </div>
      <ul className="divide-y divide-border">
        {fleet.slice(0, 8).map((f) => (
          <li key={f.id}>
            <Link href={`/equipment/${f.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-foreground/[0.03] sm:px-5">
              <div className="w-36 min-w-0 shrink-0 sm:w-44">
                <div className="truncate text-sm font-medium">{f.name}</div>
                <div className="truncate text-[11px] text-muted-foreground">{f.unitNumber}{f.hours ? ` · ${f.hours} h` : ""}</div>
              </div>
              <div className="flex h-2.5 flex-1 items-center">
                {f.earned > 0 ? (
                  <div className="h-full rounded-r-[4px]" style={{ width: `${Math.max(2, (f.earned / top) * 100)}%`, background: "var(--series-1)" }} />
                ) : f.idle ? (
                  <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium text-muted">Idle 30 days</span>
                ) : (
                  <span className="text-[11px] text-muted-foreground">Booked, no finished hours yet</span>
                )}
              </div>
              <div className="w-20 shrink-0 text-right text-sm font-medium tabular-nums">{f.earned ? fmtMoney(f.earned, currency) : "—"}</div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
