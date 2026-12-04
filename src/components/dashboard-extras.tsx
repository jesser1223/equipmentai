"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, FileText, Receipt, Truck, Wrench, type LucideIcon } from "lucide-react";
import { Panel } from "@/components/ui/page";

const ATTENTION_ICON: Record<string, { icon: LucideIcon; tone: string }> = {
  unassigned: { icon: Truck, tone: "bg-warning/15 text-warning" },
  "overdue-maint": { icon: AlertTriangle, tone: "bg-danger/15 text-danger" },
  "due-soon": { icon: Wrench, tone: "bg-warning/15 text-warning" },
  "overdue-invoice": { icon: Receipt, tone: "bg-danger/15 text-danger" },
  "draft-invoice": { icon: FileText, tone: "bg-accent/15 text-accent" },
};

export function DashboardExtras() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  }, []);

  if (!data) return <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />;

  return (
    <div className="space-y-6">
      <Panel title="Needs your attention" padded={false}>
        {data.attention?.length ? (
          <ul className="divide-y divide-border">
            {data.attention.map((a: any, i: number) => {
              const style = ATTENTION_ICON[a.type] || { icon: AlertTriangle, tone: "bg-warning/15 text-warning" };
              return (
                <li key={i}>
                  <Link href={a.href} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-foreground/5 sm:px-5">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${style.tone}`}>
                      <style.icon className="h-4 w-4" />
                    </span>
                    <span className="flex-1 font-medium">{a.label}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex items-center gap-3 px-4 py-4 text-sm text-muted-foreground sm:px-5">
            <CheckCircle2 className="h-5 w-5 text-success" /> All caught up. Nothing needs your attention.
          </div>
        )}
      </Panel>

      {data.todayJobs?.length > 0 && (
        <Panel title="Today" action={<Link href="/schedule" className="font-medium text-accent hover:underline">Schedule</Link>} padded={false}>
          <ul className="divide-y divide-border">
            {data.todayJobs.map((j: any) => (
              <li key={j.id}>
                <Link href="/schedule" className="block px-4 py-3 text-sm hover:bg-foreground/5 sm:px-5">
                  <div className="font-medium">{j.title}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {j.customer || "No customer"} · {j.equipment || "No machine yet"} · {j.status}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {data.recentActivity?.length > 0 && (
        <Panel title="Recent activity">
          <ol className="relative space-y-3 border-l border-border pl-4">
            {data.recentActivity.map((a: any, i: number) => (
              <li key={i} className="relative text-sm">
                <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-accent/70 ring-4 ring-card" />
                {a.label}
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </div>
  );
}
