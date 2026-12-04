"use client";

import { useEffect, useState } from "react";
import { ErrorState, LoadingRows, Notice, PageHeader } from "@/components/ui/page";

export default function SettingsPage() {
  const [org, setOrg] = useState<any>(null);
  const [taxPercent, setTaxPercent] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const load = async () => {
    setLoadError(false);
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      if (!res.ok) throw new Error();
      setOrg(data);
      setTaxPercent(data.taxRate != null ? String(+(Number(data.taxRate) * 100).toFixed(3)) : "");
    } catch {
      setLoadError(true);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const pct = Number(taxPercent);
    if (taxPercent.trim() === "" || isNaN(pct) || pct < 0 || pct > 30) {
      setNotice({ message: "Enter the tax rate as a percentage between 0 and 30, for example 5 for GST or 13 for HST.", tone: "error" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...org, taxRate: Math.round(pct * 1000) / 100000 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save settings.");
      setNotice({ message: "Settings saved.", tone: "success" });
    } catch (err: any) {
      setNotice({ message: err.message || "Could not save settings. Check your connection and try again.", tone: "error" });
    } finally {
      setSaving(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const set = (key: string) => (v: string) => setOrg({ ...org, [key]: v });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Company settings" description="These details appear on your quotes and invoices." />
      {notice && <Notice message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} />}

      {loadError ? (
        <div className="rounded-xl border border-border bg-card"><ErrorState message="We couldn't load your settings." onRetry={load} /></div>
      ) : !org ? (
        <div className="rounded-xl border border-border bg-card"><LoadingRows rows={6} /></div>
      ) : (
        <form onSubmit={save} className="space-y-6">
          <Section title="Company details" hint="Shown at the top of quotes and invoices.">
            <Field label="Company name" value={org.name || ""} onChange={set("name")} wide />
            <Field label="Address" value={org.address || ""} onChange={set("address")} wide />
            <Field label="Phone" value={org.phone || ""} onChange={set("phone")} type="tel" />
            <Field label="Email" value={org.email || ""} onChange={set("email")} type="email" />
            <Field label="Logo URL" value={org.logoUrl || ""} onChange={set("logoUrl")} placeholder="https://…" wide />
          </Section>

          <Section title="Tax and invoices">
            <Field label="Tax rate (%)" value={taxPercent} onChange={setTaxPercent} inputMode="decimal" placeholder="5" hint="5 for GST, 13 or 15 for HST." />
            <Field label="GST/HST number" value={org.gstNumber || ""} onChange={set("gstNumber")} />
            <Field label="Currency" value={org.currency || "CAD"} onChange={set("currency")} />
            <Field label="Invoice number prefix" value={org.invoicePrefix || "INV"} onChange={set("invoicePrefix")} hint="Invoices are numbered like INV-0001." />
            <Field label="Payment terms" value={org.paymentTerms || ""} onChange={set("paymentTerms")} placeholder="Net 30" />
            <Field label="Reply-to email" value={org.replyToEmail || ""} onChange={set("replyToEmail")} type="email" hint="Customer replies to emailed invoices go here." />
            <Field label="Default invoice notes" value={org.defaultNotes || ""} onChange={set("defaultNotes")} wide />
            <Field label="Invoice footer" value={org.invoiceFooter || ""} onChange={set("invoiceFooter")} wide />
          </Section>

          <Section title="Automatic emails" hint="All off by default. They only send once email delivery is set up for your account.">
            <Toggle checked={!!org.autoSendInvoices} onChange={(v) => setOrg({ ...org, autoSendInvoices: v })} label="Email invoices automatically when issued" />
            <Toggle checked={!!org.autoSendOverdueReminders} onChange={(v) => setOrg({ ...org, autoSendOverdueReminders: v })} label="Email one reminder when an invoice is overdue" />
            <Field label="Days overdue before the reminder (1–90)" value={String(org.overdueReminderDays ?? 7)} onChange={(v) => setOrg({ ...org, overdueReminderDays: Number(v) })} inputMode="numeric" />
            <Toggle checked={!!org.autoSendQuoteFollowUps} onChange={(v) => setOrg({ ...org, autoSendQuoteFollowUps: v })} label="Email one follow-up on sent quotes" />
            <Field label="Days to wait before the follow-up (1–90)" value={String(org.quoteFollowUpDays ?? 3)} onChange={(v) => setOrg({ ...org, quoteFollowUpDays: Number(v) })} inputMode="numeric" />
          </Section>

          <div className="sticky bottom-0 -mx-3 flex justify-end border-t border-border bg-background/90 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
            <button disabled={saving} className="w-full rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50 sm:w-auto">
              {saving ? "Saving…" : "Save settings"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-6">
      <h2 className="text-sm font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({
  label, value, onChange, type = "text", placeholder, hint, wide, inputMode,
}: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; hint?: string; wide?: boolean;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
}) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <input
        type={type}
        value={value}
        inputMode={inputMode}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
      />
      {hint && <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm sm:col-span-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
      {label}
    </label>
  );
}
