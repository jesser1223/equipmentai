"use client";

import { useCallback, useEffect, useState } from "react";
import { useOpenFromLink } from "@/lib/use-open-from-link";
import { Archive, ArchiveRestore, History, Pencil, Plus, Search, Trash2, Users, X } from "lucide-react";
import { RowActions, btn } from "@/components/ui/row-actions";
import { EmptyState, ErrorState, LoadingRows, Notice, PageHeader } from "@/components/ui/page";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";

const emptyForm = { name: "", company: "", email: "", phone: "", address: "", notes: "" };


export default function CustomersPage() {
  const [customers, setCustomers] = useState<any[]>([]);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<any>(null);
  const [history, setHistory] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [toDelete, setToDelete] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  useOpenFromLink(useCallback(() => setFormOpen(true), []));
  const [loadError, setLoadError] = useState(false);
  const load = async () => {
    try {
      const res = await fetch("/api/customers");
      const data = await res.json();
      setLoadError(!res.ok);
      setCustomers(Array.isArray(data) ? data : []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(""), 2500);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!form.name.trim()) {
      setError("Customer name is required.");
      return;
    }
    setSaving(true);
    const res = await fetch(editing ? `/api/customers/${editing.id}` : "/api/customers", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Could not save customer.");
      return;
    }
    setForm(emptyForm);
    setEditing(null);
    setFormOpen(false);
    showToast(editing ? "Customer updated" : "Customer added");
    load();
  };

  const archive = async (customer: any, archived: boolean) => {
    const res = await fetch(`/api/customers/${customer.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Could not update customer.");
      return;
    }
    showToast(archived ? "Customer archived" : "Customer restored");
    load();
    if (history?.id === customer.id) openHistory(customer.id);
  };

  const openHistory = async (id: string) => {
    const res = await fetch(`/api/customers/${id}`);
    const data = await res.json();
    if (res.ok) setHistory(data);
  };

  const remove = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setError("");
    const res = await fetch(`/api/customers/${toDelete.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setDeleting(false);
    if (!res.ok) {
      setError(data.error || "Could not delete");
      return;
    }
    setToDelete(null);
    showToast("Customer deleted");
    load();
  };

  const filtered = customers.filter((customer) => {
    const haystack = [customer.name, customer.company, customer.email, customer.phone].join(" ").toLowerCase();
    return haystack.includes(query.toLowerCase());
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Everyone you quote, schedule and invoice, with their full history."
        actions={
          !(formOpen || editing) && (
            <button onClick={() => setFormOpen(true)} className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90">
              <Plus className="h-4 w-4" /> Add customer
            </button>
          )
        }
      />
      {toast && <Notice message={toast} onClose={() => setToast("")} />}
      {error && !toDelete && <Notice message={error} tone="error" onClose={() => setError("")} />}

      {(formOpen || editing) && (
      <form onSubmit={save} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
        <div className="flex items-center justify-between sm:col-span-2">
          <h2 className="text-sm font-semibold">{editing ? `Edit ${editing.name}` : "New customer"}</h2>
          <button type="button" onClick={() => { setEditing(null); setForm(emptyForm); setFormOpen(false); }} className="rounded-lg p-1 hover:bg-foreground/5" aria-label="Close form">
            <X className="h-4 w-4" />
          </button>
        </div>
        <Field label="Name *" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
        <Field label="Company" value={form.company} onChange={(v) => setForm({ ...form, company: v })} />
        <Field label="Email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
        <Field label="Phone" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
        <Field label="Address" value={form.address} onChange={(v) => setForm({ ...form, address: v })} />
        <Field label="Notes" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
        <div className="flex items-end gap-2 sm:col-span-2">
          <button disabled={saving} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50">
            {saving ? "Saving…" : editing ? "Save changes" : "Add customer"}
          </button>
          <button type="button" onClick={() => { setEditing(null); setForm(emptyForm); setFormOpen(false); }} className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-foreground/5">
            Cancel
          </button>
        </div>
      </form>
      )}

      <div className="relative w-full max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search customers"
          className="w-full rounded-lg border border-border bg-card py-2 pl-9 pr-3 text-sm"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        {loading ? (
          <LoadingRows />
        ) : loadError ? (
          <ErrorState message="We couldn't load your customers." onRetry={load} />
        ) : filtered.length === 0 ? (
          customers.length === 0 ? (
            <EmptyState icon={Users} title="No customers yet" description="Add the people and companies you work for. You'll pick them when you quote, schedule and invoice." action="Add customer" onAction={() => setFormOpen(true)} />
          ) : (
            <div className="p-8 text-center text-sm text-muted-foreground">No customers match your search.</div>
          )
        ) : (
          <table className="w-full text-sm sm:min-w-[640px]">
            <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="hidden sm:table-cell px-4 py-3">Contact</th>
                <th className="hidden sm:table-cell px-4 py-3">Records</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((customer) => (
                <tr key={customer.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{customer.name}</div>
                    {(customer.company || customer.archivedAt) && (
                      <div className="text-xs text-muted-foreground">{[customer.company, customer.archivedAt ? "Archived" : ""].filter(Boolean).join(" · ")}</div>
                    )}
                  </td>
                  <td className="hidden sm:table-cell px-4 py-3 text-sm">
                    {customer.email ? <div className="text-muted">{customer.email}</div> : null}
                    {customer.phone ? <div className="text-xs text-muted-foreground">{customer.phone}</div> : null}
                    {!customer.email && !customer.phone && <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="hidden sm:table-cell px-4 py-3 text-xs text-muted-foreground">
                    {[["quote", customer._count?.quotes], ["job", customer._count?.jobs], ["invoice", customer._count?.invoices]]
                      .filter(([, n]) => n)
                      .map(([word, n]) => `${n} ${word}${n === 1 ? "" : "s"}`)
                      .join(" · ") || "No work yet"}
                  </td>
                  <td className="px-4 py-3">
                    <RowActions
                      label={`More actions for ${customer.name}`}
                      primary={<button onClick={() => openHistory(customer.id)} className={btn.secondary}><History className="h-3.5 w-3.5" /> History</button>}
                      items={[
                        { label: "Edit details", icon: Pencil, onClick: () => { setEditing(customer); setForm({ name: customer.name || "", company: customer.company || "", email: customer.email || "", phone: customer.phone || "", address: customer.address || "", notes: customer.notes || "" }); window.scrollTo({ top: 0, behavior: "smooth" }); } },
                        { label: customer.archivedAt ? "Restore customer" : "Archive customer", icon: customer.archivedAt ? ArchiveRestore : Archive, onClick: () => archive(customer, !customer.archivedAt) },
                        { label: "Delete customer", icon: Trash2, onClick: () => { setError(""); setToDelete(customer); }, danger: true, hidden: !!customer.archivedAt },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal open={!!history} onClose={() => setHistory(null)} title={history ? `${history.name} history` : "History"}>
        {history && (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-muted-foreground">{history.company || "No company"} · {history.email || "No email"} · {history.phone || "No phone"}</p>
            <HistoryList title="Quotes" empty="No quotes" items={(history.quotes || []).map((quote: any) => `${quote.number} · ${quote.status} · $${quote.total.toFixed(2)}`)} />
            <HistoryList title="Jobs" empty="No jobs" items={(history.jobs || []).map((job: any) => `${job.title} · ${job.status}${job.startDate ? ` · ${new Date(job.startDate).toLocaleDateString()}` : ""}`)} />
            <HistoryList title="Invoices" empty="No invoices" items={(history.invoices || []).map((invoice: any) => `${invoice.number} · ${invoice.status} · balance $${Math.max(0, invoice.total - invoice.amountPaid).toFixed(2)}`)} />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => !deleting && setToDelete(null)}
        onConfirm={remove}
        title="Delete customer?"
        description={toDelete ? `Delete “${toDelete.name}”? This is only allowed when the customer has no quotes, jobs, or invoices.` : ""}
        confirmLabel="Delete Customer"
        loading={deleting}
        error={error}
      />
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="text-xs font-medium text-muted-foreground">
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" />
    </label>
  );
}

function HistoryList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{title}</h3>
      {items.length === 0 ? <p className="text-xs text-muted-foreground">{empty}</p> : (
        <ul className="space-y-1">{items.map((item) => <li key={item}>{item}</li>)}</ul>
      )}
    </div>
  );
}
