"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, Truck, AlertTriangle, Receipt, MapPin, Clock } from "lucide-react";

export function MetricCards() {
  const [metrics, setMetrics] = useState<any>({});
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    fetch("/api/dashboard")
      .then((r) => r.json())
      .then(setMetrics)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 60000);
    return () => clearInterval(id);
  }, []);

  const items = [
    { label: "Active jobs", value: metrics.activeJobs ?? 0, href: "/schedule", icon: Calendar, sub: "scheduled or in progress" },
    { label: "Today", value: metrics.jobsToday ?? 0, href: "/schedule", icon: Clock, sub: "jobs scheduled today" },
    { label: "Need a machine", value: metrics.unassignedJobs ?? 0, href: "/schedule", icon: MapPin, sub: "unassigned", accent: (metrics.unassignedJobs || 0) > 0 },
    { label: "Machines available", value: metrics.equipmentAvailable ?? 0, href: "/equipment", icon: Truck, sub: "ready to assign" },
    { label: "Maintenance", value: (metrics.overdueMaintenance || 0) + (metrics.dueSoonMaintenance || 0), href: "/equipment", icon: AlertTriangle, sub: `${metrics.overdueMaintenance || 0} overdue · ${metrics.dueSoonMaintenance || 0} soon`, accent: (metrics.overdueMaintenance || 0) > 0 },
    { label: "Outstanding", value: new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(Number(metrics.outstandingBalance || 0)), href: "/invoices", icon: Receipt, sub: `${metrics.unpaidInvoices || 0} unpaid invoices` },
  ];

  if (loading) {
    return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">{items.map((m) => <div key={m.label} className="h-[104px] animate-pulse rounded-xl border border-border bg-card" />)}</div>;
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
      {items.map((m) => (
        <Link
          key={m.label}
          href={m.href}
          className="group rounded-xl border border-border bg-card p-4 transition-colors hover:border-accent/40"
        >
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground">{m.label}</p>
              <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{m.value}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{m.sub}</p>
            </div>
            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${m.accent ? "bg-danger/15 text-danger" : "bg-foreground/5 text-muted group-hover:text-accent"}`}>
              <m.icon className="h-4 w-4" />
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}
