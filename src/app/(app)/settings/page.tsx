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
          </Section>

          <Section title="Logo and invoice look" hint="Your logo goes at the top of every invoice, quote and email.">
            <LogoPicker logoUrl={org.logoUrl || ""} onChange={(logoUrl) => setOrg({ ...org, logoUrl })} onError={(message) => setNotice({ message, tone: "error" })} />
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

function LogoPicker({ logoUrl, onChange, onError }: { logoUrl: string; onChange: (url: string | null) => void; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return onError("The logo must be 2 MB or smaller.");
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/settings/logo", { method: "PUT", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not upload the logo.");
      onChange(data.logoUrl);
    } catch (err: any) {
      onError(err.message || "Could not upload the logo.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/settings/logo", { method: "DELETE" });
      if (!res.ok) throw new Error();
      onChange(null);
    } catch {
      onError("Could not remove the logo.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4 sm:col-span-2 sm:flex-row sm:items-center">
      <div className="flex h-20 w-44 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-white p-2">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="Company logo" className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-xs text-slate-500">No logo yet</span>
        )}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <label className={`cursor-pointer rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground hover:opacity-90 ${busy ? "pointer-events-none opacity-50" : ""}`}>
            {busy ? "Working…" : logoUrl ? "Replace logo" : "Upload logo"}
            <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {logoUrl && <button type="button" onClick={remove} disabled={busy} className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-foreground/5">Remove</button>}
          <a href="/api/settings/invoice-preview" target="_blank" rel="noopener" className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-foreground/5">See a sample invoice</a>
        </div>
        <p className="text-xs text-muted-foreground">PNG or JPG, up to 2 MB. A wide logo on a white or clear background looks best. Save your other details first to see them on the sample.</p>
      </div>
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
