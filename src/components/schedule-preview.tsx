"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { Panel } from "@/components/ui/page";

export function SchedulePreview() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/jobs")
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        const open = list.filter((j: any) => !["Completed", "Cancelled", "Invoiced"].includes(j.status));
        open.sort((a: any, b: any) => (a.startDate ? new Date(a.startDate).getTime() : Infinity) - (b.startDate ? new Date(b.startDate).getTime() : Infinity));
        setJobs(open.slice(0, 5));
      })
      .catch(() => setJobs([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <Panel title="Upcoming jobs" action={<Link href="/schedule" className="font-medium text-accent hover:underline">View schedule</Link>} padded={false}>
      {loading ? (
        <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-foreground/5" />)}</div>
      ) : jobs.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground">
          <CalendarPlus className="h-6 w-6" />
          No upcoming jobs.
          <Link href="/schedule" className="font-medium text-accent hover:underline">Book a job</Link>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {jobs.map((job) => {
            const d = job.startDate ? new Date(job.startDate) : null;
            return (
              <li key={job.id}>
                <Link href="/schedule" className="flex items-center gap-3 px-4 py-3 hover:bg-foreground/5 sm:px-5">
                  <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-background text-center leading-none">
                    {d ? (
                      <>
                        <span className="text-[10px] font-semibold uppercase text-accent">{d.toLocaleDateString("en-CA", { month: "short" })}</span>
                        <span className="mt-0.5 text-base font-bold">{d.getDate()}</span>
                      </>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">TBD</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{job.title}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {job.customer?.name || "No customer"}
                      {d ? ` · ${d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })}` : ""}
                      {job.equipment?.name ? ` · ${job.equipment.name}` : ""}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
