"use client";

import Link from "next/link";
import { CheckCircle2, MapPin, Navigation, Phone, Truck } from "lucide-react";
import { timeOfDay } from "@/lib/format";

type TodayJob = {
  id: string; title: string; status: string; startDate: string | null; location: string | null;
  customer: string | null; customerPhone?: string | null; equipment: string | null;
};

/** Phones only: today's jobs as big tappable cards, for operators out on site. */
export function TodayMobile({ jobs }: { jobs: TodayJob[] | null }) {
  if (!jobs) return null;
  return (
    <section className="sm:hidden">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Today</h2>
        <Link href="/schedule" className="text-sm font-medium text-accent">Full schedule</Link>
      </div>
      {jobs.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted">Nothing booked today.</div>
      ) : (
        <ul className="space-y-3">
          {jobs.map((j) => {
            const time = j.startDate ? timeOfDay(j.startDate) : "";
            return (
              <li key={j.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-accent">{time || "Any time"}{j.status === "In Progress" ? " · In progress" : ""}</div>
                    <div className="mt-0.5 text-base font-semibold leading-snug">{j.title}</div>
                    <div className="text-sm text-muted">{j.customer || "No customer"}</div>
                  </div>
                </div>
                <div className="mt-2 space-y-1 text-sm text-muted">
                  {j.location && <div className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{j.location}</div>}
                  <div className="flex items-start gap-2"><Truck className="mt-0.5 h-4 w-4 shrink-0" />{j.equipment || "No machine yet"}</div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {j.location ? (
                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.location)}`} target="_blank" rel="noreferrer"
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-border py-2.5 text-sm font-medium">
                      <Navigation className="h-4 w-4" /> Directions
                    </a>
                  ) : <span />}
                  {j.customerPhone ? (
                    <a href={`tel:${j.customerPhone.replace(/[^\d+]/g, "")}`} className="flex items-center justify-center gap-1.5 rounded-lg border border-border py-2.5 text-sm font-medium">
                      <Phone className="h-4 w-4" /> Call
                    </a>
                  ) : <span />}
                  <Link href={`/schedule?finish=${j.id}`} className="flex items-center justify-center gap-1.5 rounded-lg bg-accent py-2.5 text-sm font-semibold text-accent-foreground">
                    <CheckCircle2 className="h-4 w-4" /> Finish
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
