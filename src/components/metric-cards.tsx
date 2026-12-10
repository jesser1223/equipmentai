"use client";

import Link from "next/link";
import { AlertTriangle, Calendar, Clock, MapPin, Truck } from "lucide-react";

/** Day-to-day numbers. Warning tiles only appear when something actually needs attention. */
export function MetricCards({ metrics }: { metrics: any | null }) {
  if (!metrics) {
    return <div className="grid grid-cols-3 gap-3">{[0, 1, 2].map((i) => <div key={i} className="h-[88px] animate-pulse rounded-xl border border-border bg-card" />)}</div>;
  }
  const maint = (metrics.overdueMaintenance || 0) + (metrics.dueSoonMaintenance || 0);
  const items = [
    { label: "Jobs today", value: metrics.jobsToday ?? 0, href: "/schedule", icon: Clock, sub: "on the schedule" },
    { label: "Open jobs", value: metrics.activeJobs ?? 0, href: "/schedule", icon: Calendar, sub: "scheduled or in progress" },
    { label: "Machines free", value: metrics.equipmentAvailable ?? 0, href: "/equipment", icon: Truck, sub: "ready to assign" },
    ...(metrics.unassignedJobs > 0 ? [{ label: "Need a machine", value: metrics.unassignedJobs, href: "/schedule", icon: MapPin, sub: "jobs without equipment", warn: true }] : []),
    ...(maint > 0 ? [{ label: "Service due", value: maint, href: "/maintenance", icon: AlertTriangle, sub: `${metrics.overdueMaintenance || 0} overdue · ${metrics.dueSoonMaintenance || 0} soon`, warn: (metrics.overdueMaintenance || 0) > 0 }] : []),
  ];
  return (
    <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${items.length > 3 ? "lg:grid-cols-5" : ""}`}>
      {items.map((m) => (
        <Link key={m.label} href={m.href} className="group flex items-center gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-accent/50">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${"warn" in m && m.warn ? "bg-danger/10 text-danger" : "bg-accent/15 text-accent"}`}>
            <m.icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-2xl font-semibold leading-none tracking-tight tabular-nums">{m.value}</p>
            <p className="mt-1 truncate text-xs font-medium text-muted">{m.label}</p>
            <p className="truncate text-[11px] text-muted-foreground">{m.sub}</p>
          </div>
        </Link>
      ))}
    </div>
  );
}
