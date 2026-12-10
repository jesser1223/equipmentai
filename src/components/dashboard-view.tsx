"use client";

import { useEffect, useState } from "react";
import { MetricCards } from "@/components/metric-cards";
import { MoneyPanel, FleetEarnings } from "@/components/money-panel";
import { SchedulePreview } from "@/components/schedule-preview";
import { DashboardExtras } from "@/components/dashboard-extras";
import { TodayMobile } from "@/components/today-mobile";

export function DashboardView() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    const load = () => fetch("/api/dashboard", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setData(d)).catch(() => {});
    load();
    const id = setInterval(load, 60000);
    return () => clearInterval(id);
  }, []);

  return (
    <>
      <TodayMobile jobs={data?.todayJobs ?? null} />
      <MoneyPanel money={data?.money ?? null} />
      <MetricCards metrics={data} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <SchedulePreview />
          <FleetEarnings fleet={data?.fleet ?? null} currency={data?.money?.currency || "CAD"} />
        </div>
        <DashboardExtras data={data} />
      </div>
    </>
  );
}
