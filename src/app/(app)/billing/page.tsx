"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CreditCard } from "lucide-react";
import { LoadingRows, Notice, PageHeader } from "@/components/ui/page";

const STATUS: Record<string, { label: string; tone: string }> = {
  trialing: { label: "Free trial", tone: "bg-accent/15 text-accent" },
  active: { label: "Active", tone: "bg-success/15 text-success" },
  past_due: { label: "Payment overdue", tone: "bg-warning/15 text-warning" },
  unpaid: { label: "Payment overdue", tone: "bg-warning/15 text-warning" },
  canceled: { label: "Cancelled", tone: "bg-foreground/10 text-muted" },
  incomplete: { label: "Payment incomplete", tone: "bg-warning/15 text-warning" },
};

const INCLUDED = [
  "Unlimited equipment, jobs, customers, quotes and invoices",
  "Built-in AI assistant",
  "Maintenance tracking and equipment documents",
  "PDF quotes, invoices and receipts",
];

function day(d: string | null | undefined) {
  return d ? new Date(d).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" }) : "";
}

export default function BillingPage() {
  const [org, setOrg] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/billing/status")
      .then((r) => r.json())
      .then(setOrg)
      .catch(() => setError("We couldn't load your billing details. Please refresh the page."))
      .finally(() => setLoading(false));
  }, []);

  const go = async (url: string) => {
    setError("");
    setBusy(true);
    try {
      const res = await fetch(url, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error || "Online payment isn't available right now. Please contact us and we'll set up your subscription.");
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const status = org?.subscriptionStatus ? STATUS[org.subscriptionStatus] || { label: org.subscriptionStatus, tone: "bg-foreground/10 text-muted" } : { label: "No subscription yet", tone: "bg-foreground/10 text-muted" };
  const subscribed = org?.subscriptionStatus === "active" || org?.subscriptionStatus === "past_due";

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Plan & billing" description="One simple plan for your whole company." />
      {error && <Notice message={error} tone="error" onClose={() => setError("")} />}

      {loading ? (
        <div className="rounded-xl border border-border bg-card"><LoadingRows rows={3} /></div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-5">
            <div>
              <p className="text-sm text-muted-foreground">EquipmentAI</p>
              <p className="mt-1 text-3xl font-bold tracking-tight">$149 <span className="text-base font-medium text-muted-foreground">CAD / month</span></p>
              <p className="mt-1 text-xs text-muted-foreground">Per company, not per user.</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${status.tone}`}>{status.label}</span>
          </div>

          <div className="space-y-2 border-b border-border p-5 text-sm">
            {org?.subscriptionStatus === "trialing" && org?.daysRemaining != null && (
              <p><strong>{org.daysRemaining} day{org.daysRemaining === 1 ? "" : "s"}</strong> left in your free trial{org.trialEnd ? ` (ends ${day(org.trialEnd)})` : ""}.</p>
            )}
            {org?.subscriptionStatus !== "trialing" && org?.currentPeriodEnd && (
              <p>{org.cancelAtPeriodEnd ? "Access continues until" : "Next billing date:"} <strong>{day(org.currentPeriodEnd)}</strong></p>
            )}
            {org?.graceUntil && <p className="text-warning">Please update your payment method by {day(org.graceUntil)} to keep access.</p>}
            {!org?.subscriptionStatus && <p className="text-muted-foreground">Start your subscription any time. Your data stays exactly as it is.</p>}
            <ul className="mt-3 space-y-1.5">
              {INCLUDED.map((i) => (
                <li key={i} className="flex items-start gap-2 text-muted"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />{i}</li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-2 p-5 sm:flex-row">
            {!subscribed && (
              <button onClick={() => go("/api/billing/checkout")} disabled={busy} className="flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground hover:opacity-90 disabled:opacity-50">
                <CreditCard className="h-4 w-4" /> {busy ? "Opening…" : "Start subscription"}
              </button>
            )}
            {org?.stripeCustomerId && (
              <button onClick={() => go("/api/billing/portal")} disabled={busy} className="rounded-lg border border-border px-5 py-2.5 text-sm hover:bg-foreground/5 disabled:opacity-50">
                Manage payment method & invoices
              </button>
            )}
          </div>
        </div>
      )}

      <p className="text-xs leading-relaxed text-muted-foreground">
        30-day free trial, no card required. After the trial a payment method is needed to keep using EquipmentAI. If a payment fails you have 7 days to update it. If you cancel, you keep access until the end of the period you paid for. Your data is never deleted.
      </p>
    </div>
  );
}
