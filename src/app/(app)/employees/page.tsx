"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, HardHat, Mail, Pencil, Plus, Smartphone, Trash2, UserX } from "lucide-react";
import { EmptyState, ErrorState, LoadingRows, Notice, PageHeader, toneOf } from "@/components/ui/page";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RowActions, btn } from "@/components/ui/row-actions";
import { useOpenFromLink } from "@/lib/use-open-from-link";

type Employee = {
  id: string; name: string; title: string | null; phone: string | null; email: string | null;
  chargeRate: number; wage: number; includedByDefault: boolean; active: boolean; notes: string | null;
  login: "none" | "invited" | "expired" | "active"; loginEmail: string | null; _count: { jobs: number };
};

const emptyForm = { name: "", title: "", phone: "", email: "", chargeRate: "", wage: "", includedByDefault: false, notes: "", active: true };
const money = (n: number) => (n > 0 ? `$${n.toFixed(2).replace(/\.00$/, "")}/hr` : "—");

const LOGIN_LABEL: Record<Employee["login"], { text: string; cls: string }> = {
  none: { text: "No login", cls: "bg-foreground/[0.06] text-muted" },
  invited: { text: "Invited", cls: "bg-accent/15 text-accent" },
  expired: { text: "Invite expired", cls: "bg-warning/15 text-warning" },
  active: { text: "Crew app", cls: "bg-success/15 text-success" },
};

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [toDelete, setToDelete] = useState<Employee | null>(null);
  const [toRevoke, setToRevoke] = useState<Employee | null>(null);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<{ employee: Employee; link?: string; emailed?: boolean; note?: string; copied?: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/employees", { cache: "no-store" });
      const data = await res.json();
      setLoadError(!Array.isArray(data));
      setEmployees(Array.isArray(data) ? data : []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const openNew = useCallback(() => { setEditing(null); setForm(emptyForm); setError(""); setFormOpen(true); }, []);
  useOpenFromLink(openNew);
  const openEdit = (e: Employee) => {
    setEditing(e);
    setForm({ name: e.name, title: e.title || "", phone: e.phone || "", email: e.email || "", chargeRate: e.chargeRate ? String(e.chargeRate) : "", wage: e.wage ? String(e.wage) : "", includedByDefault: e.includedByDefault, notes: e.notes || "", active: e.active });
    setError("");
    setFormOpen(true);
  };

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setError("");
    const res = await fetch(editing ? `/api/employees/${editing.id}` : "/api/employees", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(data.error || "Couldn't save. Please try again.");
    setFormOpen(false);
    setToast(editing ? `${form.name} updated.` : `${form.name} added.`);
    load();
  };

  const sendInvite = async (e: Employee, send: boolean) => {
    setBusy(true);
    const res = await fetch(`/api/employees/${e.id}/invite`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ send }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setInvite({ employee: e, note: data.error || "Couldn't create the invite." });
    setInvite({ employee: e, link: data.link, emailed: data.emailed, note: data.emailError || undefined });
    load();
  };

  const copy = async () => {
    if (!invite?.link) return;
    try {
      await navigator.clipboard.writeText(invite.link);
      setInvite({ ...invite, copied: true });
    } catch {
      setInvite({ ...invite, note: "Couldn't copy automatically. Select the link and copy it." });
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    setBusy(true);
    const res = await fetch(`/api/employees/${toDelete.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setToDelete(null);
    setToast(res.ok ? data.message || `${toDelete.name} removed.` : data.error || "Couldn't remove.");
    load();
  };

  const revoke = async () => {
    if (!toRevoke) return;
    setBusy(true);
    const res = await fetch(`/api/employees/${toRevoke.id}/invite`, { method: "DELETE" });
    setBusy(false);
    setToRevoke(null);
    setToast(res.ok ? `${toRevoke.name} can no longer sign in.` : "Couldn't turn off the login.");
    load();
  };

  const active = employees.filter((e) => e.active);
  const inactive = employees.filter((e) => !e.active);
  const input = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";

  const row = (e: Employee) => {
    const login = LOGIN_LABEL[e.login];
    return (
      <tr key={e.id} className={`border-b border-border last:border-0 ${e.active ? "" : "opacity-60"}`}>
        <td className="px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-bold text-accent">
              {e.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{e.name}</div>
              <div className="truncate text-xs text-muted-foreground">{[e.title, e.phone].filter(Boolean).join(" · ") || "—"}</div>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-sm tabular-nums">
          {money(e.chargeRate)}
          {e.includedByDefault && <div className="text-[11px] text-muted-foreground">Usually in machine rate</div>}
        </td>
        <td className="px-4 py-3 text-sm tabular-nums">{money(e.wage)}</td>
        <td className="hidden px-4 py-3 text-sm tabular-nums text-muted md:table-cell">{e._count.jobs}</td>
        <td className="px-4 py-3">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${e.active ? login.cls : "bg-foreground/[0.06] text-muted"}`}>{e.active ? login.text : "Inactive"}</span>
        </td>
        <td className="px-4 py-3 text-right">
          <RowActions
            label={`More actions for ${e.name}`}
            primary={e.active && e.login !== "active" ? (
              <button onClick={() => setInvite({ employee: e })} className={btn.secondary}><Smartphone className="h-3.5 w-3.5" /> {e.login === "none" ? "Invite" : "Re-invite"}</button>
            ) : undefined}
            items={[
              { label: "Edit", icon: Pencil, onClick: () => openEdit(e) },
              { label: "Send a new invite", icon: Mail, onClick: () => setInvite({ employee: e }), hidden: !e.active || e.login !== "active" },
              { label: "Turn off crew login", icon: UserX, onClick: () => setToRevoke(e), hidden: e.login === "none" },
              { label: e._count.jobs ? "Remove (keeps job history)" : "Delete", icon: Trash2, danger: true, onClick: () => setToDelete(e), hidden: !e.active && e._count.jobs > 0 },
            ]}
          />
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employees"
        description="Your crew, what you bill for them and what you pay them. Invite them to the crew app to see their jobs and log hours."
        actions={<button onClick={openNew} className={btn.pagePrimary}><Plus className="h-4 w-4" /> Add employee</button>}
      />
      {toast && <Notice message={toast} tone={toneOf(toast)} onClose={() => setToast("")} />}

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        {loading ? <LoadingRows /> : loadError ? <ErrorState onRetry={load} /> : employees.length === 0 ? (
          <EmptyState icon={HardHat} title="No employees yet" description="Add your operators and labourers with what you charge and pay per hour. Then put them on jobs, and their hours go on the invoice." action="Add employee" onAction={openNew} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Charge rate</th>
                  <th className="px-4 py-2.5">Wage</th>
                  <th className="hidden px-4 py-2.5 md:table-cell">Jobs</th>
                  <th className="px-4 py-2.5">Login</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {active.map(row)}
                {inactive.length > 0 && (
                  <tr><td colSpan={6} className="bg-foreground/[0.02] px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Inactive</td></tr>
                )}
                {inactive.map(row)}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CrewAppHelp onCrewApp={employees.filter((e) => e.login === "active").length} />

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? `Edit ${editing.name}` : "Add employee"}>
        <form onSubmit={save} className="space-y-4">
          {error && <Notice message={error} tone="error" />}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Name *</span>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} placeholder="Mike Doyle" /></label>
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Job title</span>
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={input} placeholder="Operator" list="employee-titles" />
              <datalist id="employee-titles"><option value="Operator" /><option value="Labourer" /><option value="Foreman" /><option value="Truck driver" /></datalist></label>
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Phone</span>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={input} inputMode="tel" /></label>
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Email (their crew app username)</span>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={input} /></label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Charge rate ($/hour, billed to customers)</span>
              <input type="number" min="0" step="0.01" value={form.chargeRate} onChange={(e) => setForm({ ...form, chargeRate: e.target.value })} className={input} placeholder="65" /></label>
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Wage ($/hour, what you pay them)</span>
              <input type="number" min="0" step="0.01" value={form.wage} onChange={(e) => setForm({ ...form, wage: e.target.value })} className={input} placeholder="32" /></label>
          </div>
          <label className="flex items-start gap-2.5 rounded-lg border border-border p-3 text-sm">
            <input type="checkbox" checked={form.includedByDefault} onChange={(e) => setForm({ ...form, includedByDefault: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
            <span><span className="font-medium">Usually included in the machine rate</span>
              <span className="block text-xs text-muted-foreground">For operators whose time is already in your machine&rsquo;s hourly rate. You can still change it on each job. Their wage still counts toward the job&rsquo;s cost.</span></span>
          </label>
          {editing && (
            <label className="flex items-center gap-2.5 text-sm">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
              Active (inactive people can&rsquo;t be added to jobs or use the crew app)
            </label>
          )}
          <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Notes</span>
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={input} rows={2} placeholder="Tickets, certifications, anything useful" /></label>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setFormOpen(false)} className={btn.pageSecondary}>Cancel</button>
            <button disabled={saving} className={btn.pagePrimary}>{saving ? "Saving…" : editing ? "Save changes" : "Add employee"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!invite} onClose={() => setInvite(null)} title={invite ? `Crew app for ${invite.employee.name}` : ""}>
        {invite && (
          <div className="space-y-4 text-sm">
            {!invite.link ? (
              <>
                <p className="text-muted">
                  {invite.employee.name} gets their own login to see <strong>only their jobs</strong> (where, when, which machine and notes) and log their hours from their phone.
                  They can&rsquo;t see prices, invoices, customers&rsquo; accounts or anything else.
                </p>
                {invite.employee.email ? (
                  <p>Their username will be <strong>{invite.employee.email}</strong>.</p>
                ) : (
                  <Notice tone="error" message={`Add an email address for ${invite.employee.name} first (Edit). It's their username.`} />
                )}
                {invite.note && <Notice tone="error" message={invite.note} />}
                <div className="flex flex-wrap justify-end gap-2">
                  <button disabled={busy || !invite.employee.email} onClick={() => sendInvite(invite.employee, false)} className={btn.pageSecondary}><Copy className="h-4 w-4" /> Get a link to text them</button>
                  <button disabled={busy || !invite.employee.email} onClick={() => sendInvite(invite.employee, true)} className={btn.pagePrimary}><Mail className="h-4 w-4" /> {busy ? "Working…" : "Email the invite"}</button>
                </div>
              </>
            ) : (
              <>
                {invite.emailed && <Notice message={`Invite emailed to ${invite.employee.email}.`} />}
                {invite.note && <Notice tone="error" message={invite.note} />}
                <p className="text-muted">Send this link to {invite.employee.name} (by text is fine). It lets them set a password and works for 7 days. Anyone with the link can set up this login, so only send it to them.</p>
                <div className="flex gap-2">
                  <input readOnly value={invite.link} onFocus={(e) => e.target.select()} className={`${input} font-mono text-xs`} />
                  <button onClick={copy} className={btn.pageSecondary}>{invite.copied ? <><Check className="h-4 w-4" /> Copied</> : <><Copy className="h-4 w-4" /> Copy</>}</button>
                </div>
                <div className="flex justify-end"><button onClick={() => setInvite(null)} className={btn.pagePrimary}>Done</button></div>
              </>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        title={toDelete?._count.jobs ? `Remove ${toDelete?.name}?` : `Delete ${toDelete?.name}?`}
        description={toDelete?._count.jobs
          ? "They've worked jobs, so they'll be marked inactive and kept in your job history. Their crew login is turned off."
          : "They'll be deleted, and their crew login (if any) is turned off. This can't be undone."}
        confirmLabel={toDelete?._count.jobs ? "Remove" : "Delete"}
        loading={busy}
        onConfirm={remove}
        onClose={() => setToDelete(null)}
      />
      <ConfirmDialog
        open={!!toRevoke}
        title={`Turn off ${toRevoke?.name}'s crew login?`}
        description="They're signed out straight away and can't sign in again. Their employee record and hours stay. You can invite them again later."
        confirmLabel="Turn off login"
        loading={busy}
        onConfirm={revoke}
        onClose={() => setToRevoke(null)}
      />
    </div>
  );
}

/** Where the crew app is and how people get on it: the owner never sees it themselves, so spell it out. */
function CrewAppHelp({ onCrewApp }: { onCrewApp: number }) {
  const [address, setAddress] = useState("");
  const [copied, setCopied] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setAddress(`${window.location.host}/login`), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`https://${address}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };
  const steps = [
    ["Add their email", "Edit the person and put in the email they’ll sign in with."],
    ["Send the invite", "Click Invite, then “Get a link to text them” and text it to their phone."],
    ["They pick a password", "They open the link, choose a password and land on their jobs. Tell them to add it to their home screen."],
  ];
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"><Smartphone className="h-5 w-5" /></span>
          <div>
            <h2 className="font-semibold">The crew app</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">
              Your crew sign in on their phone at <span className="font-medium text-foreground">{address || "your EquipmentAI address /login"}</span> with
              their own email. They see only their own jobs (where, when, which machine, the customer’s number and directions) and log
              their hours, which fill in when you finish the job. They never see prices, invoices or your other customers.
              {onCrewApp > 0 && <> <span className="font-medium text-foreground">{onCrewApp} {onCrewApp === 1 ? "person is" : "people are"} on it.</span></>}
            </p>
          </div>
        </div>
        <button onClick={copy} disabled={!address} className={`${btn.secondary} shrink-0`}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy the sign-in address"}
        </button>
      </div>
      <ol className="mt-4 grid gap-2.5 sm:grid-cols-3">
        {steps.map(([title, text], i) => (
          <li key={title} className="rounded-lg border border-border p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground/[0.07] text-[11px] font-semibold">{i + 1}</span>
              {title}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
