"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight } from "lucide-react";
import { timeOfDay } from "@/lib/format";

type Machine = { id: string; name: string; unitNumber?: string | null; status?: string | null };
type Job = {
  id: string; title: string; status: string; startDate: string | null; endDate?: string | null;
  equipmentId?: string | null; machines?: { equipmentId: string }[]; customer?: { name?: string | null } | null;
};

const DAY = 86400000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const monday = (d: Date) => { const s = startOfDay(d); const back = (s.getDay() + 6) % 7; return new Date(s.getFullYear(), s.getMonth(), s.getDate() - back); };
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const TONE: Record<string, string> = {
  Scheduled: "border-l-accent bg-accent/10 hover:bg-accent/20",
  "In Progress": "border-l-[color:var(--series-1)] bg-[color:var(--series-1)]/10 hover:bg-[color:var(--series-1)]/20",
  Completed: "border-l-foreground/25 bg-foreground/[0.04] text-muted hover:bg-foreground/[0.08]",
};

/** One row per machine, one column per day: who has which machine, and where the gaps are. */
export function WeekBoard({ jobs, equipment, onOpen }: { jobs: Job[]; equipment: Machine[]; onOpen: (job: Job) => void }) {
  const [weekStart, setWeekStart] = useState(() => monday(new Date()));
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const today = startOfDay(new Date());

  const weekJobs = useMemo(() => {
    const end = addDays(weekStart, 7).getTime();
    return jobs.filter((j) => {
      if (!j.startDate || j.status === "Cancelled") return false;
      const s = startOfDay(new Date(j.startDate)).getTime();
      const e = startOfDay(new Date(j.endDate || j.startDate)).getTime();
      return s < end && e >= weekStart.getTime();
    });
  }, [jobs, weekStart]);

  const covers = (j: Job, day: Date) => {
    const s = startOfDay(new Date(j.startDate!)).getTime();
    const e = Math.max(s, startOfDay(new Date(j.endDate || j.startDate!)).getTime());
    return day.getTime() >= s && day.getTime() <= e;
  };
  const usesMachine = (j: Job, id: string) => j.equipmentId === id || (j.machines || []).some((m) => m.equipmentId === id);
  const machines = equipment.filter((m) => m.status !== "Inactive").sort((a, b) => a.name.localeCompare(b.name));
  const unassigned = weekJobs.filter((j) => !j.equipmentId && !(j.machines || []).length);
  const rows: { id: string; label: string; sub?: string | null; status?: string | null; match: (j: Job) => boolean }[] = [
    ...machines.map((m) => ({ id: m.id, label: m.name, sub: m.unitNumber, status: m.status, match: (j: Job) => usesMachine(j, m.id) })),
    ...(unassigned.length ? [{ id: "none", label: "No machine yet", sub: "Assign one", status: null, match: (j: Job) => !j.equipmentId && !(j.machines || []).length }] : []),
  ];

  const booked = machines.reduce((t, m) => t + days.filter((d) => d.getDay() !== 0 && d.getDay() !== 6 && weekJobs.some((j) => usesMachine(j, m.id) && covers(j, d))).length, 0);
  const capacity = machines.length * 5;
  const end = addDays(weekStart, 6);
  const mon = (d: Date) => d.toLocaleDateString("en-CA", { month: "short" });
  const label = weekStart.getMonth() === end.getMonth()
    ? `${mon(weekStart)} ${weekStart.getDate()} – ${end.getDate()}, ${end.getFullYear()}`
    : `${mon(weekStart)} ${weekStart.getDate()} – ${mon(end)} ${end.getDate()}, ${end.getFullYear()}`;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-1">
          <button onClick={() => setWeekStart(addDays(weekStart, -7))} className="rounded-lg p-1.5 hover:bg-foreground/5" aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></button>
          <div className="min-w-40 text-center text-sm font-semibold">{label}</div>
          <button onClick={() => setWeekStart(addDays(weekStart, 7))} className="rounded-lg p-1.5 hover:bg-foreground/5" aria-label="Next week"><ChevronRight className="h-4 w-4" /></button>
          {!sameDay(weekStart, monday(new Date())) && (
            <button onClick={() => setWeekStart(monday(new Date()))} className="ml-1 rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-foreground/5">This week</button>
          )}
        </div>
        <div className="text-xs text-muted">
          {weekJobs.length} job{weekJobs.length === 1 ? "" : "s"}
          {capacity > 0 && <> · machines booked <span className="font-semibold text-foreground">{booked}</span> of {capacity} weekdays ({Math.round((booked / capacity) * 100)}%)</>}
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[920px]" style={{ gridTemplateColumns: "190px repeat(7, minmax(0, 1fr))" }}>
          <div className="sticky left-0 z-10 border-b border-border bg-card" />
          {days.map((d) => {
            const isToday = sameDay(d, today);
            const weekend = d.getDay() === 0 || d.getDay() === 6;
            return (
              <div key={d.toISOString()} className={`border-b border-l border-border px-2 py-2 text-center ${weekend ? "bg-foreground/[0.02]" : ""}`}>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{d.toLocaleDateString("en-CA", { weekday: "short" })}</div>
                <div className={`mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${isToday ? "bg-accent text-accent-foreground" : ""}`}>{d.getDate()}</div>
              </div>
            );
          })}
          {rows.map((r) => (
            <Row key={r.id} row={r} days={days} jobs={weekJobs.filter(r.match)} covers={covers} onOpen={onOpen} today={today} />
          ))}
          {rows.length === 0 && <div className="col-span-8 p-8 text-center text-sm text-muted-foreground">Add your machines to see the week by machine.</div>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-border px-4 py-2.5 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-accent" /> Scheduled</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--series-1)" }} /> In progress</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-foreground/25" /> Done</span>
        <span className="ml-auto">Click a job to open it</span>
      </div>
    </div>
  );
}

function Row({ row, days, jobs, covers, onOpen, today }: {
  row: { id: string; label: string; sub?: string | null; status?: string | null };
  days: Date[]; jobs: Job[]; covers: (j: Job, d: Date) => boolean; onOpen: (j: Job) => void; today: Date;
}) {
  const inShop = row.status === "Maintenance";
  return (
    <>
      <div className="sticky left-0 z-10 flex flex-col justify-center border-b border-border bg-card px-4 py-2.5">
        <div className="truncate text-sm font-medium">{row.label}</div>
        <div className="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
          {row.sub}
          {inShop && <span className="rounded bg-warning/15 px-1 font-medium text-warning">In the shop</span>}
        </div>
      </div>
      {days.map((d) => {
        const here = jobs.filter((j) => covers(j, d)).sort((a, b) => new Date(a.startDate!).getTime() - new Date(b.startDate!).getTime());
        const weekend = d.getDay() === 0 || d.getDay() === 6;
        return (
          <div key={d.toISOString()} className={`min-h-[64px] space-y-1 border-b border-l border-border p-1 ${weekend ? "bg-foreground/[0.02]" : ""} ${sameDay(d, today) ? "bg-accent/[0.04]" : ""}`}>
            {here.map((j) => {
              const first = sameDay(new Date(j.startDate!), d);
              const time = first ? timeOfDay(j.startDate) : "";
              return (
                <button
                  key={j.id}
                  onClick={() => onOpen(j)}
                  title={`${j.title} · ${j.customer?.name || ""}`}
                  className={`block w-full rounded-md border-l-[3px] px-1.5 py-1 text-left transition-colors ${TONE[j.status] || TONE.Scheduled}`}
                >
                  <div className="flex items-center gap-1 truncate text-[11.5px] font-semibold leading-tight">
                    {j.status === "Completed" && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                    <span className="truncate">{first ? j.title : `↳ ${j.title}`}</span>
                  </div>
                  <div className="truncate text-[10.5px] leading-tight text-muted">{[time, j.customer?.name].filter(Boolean).join(" · ")}</div>
                </button>
              );
            })}
          </div>
        );
      })}
    </>
  );
}
