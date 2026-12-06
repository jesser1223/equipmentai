"use client";

import { useEffect, useState } from "react";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { EmptyState, ErrorState, LoadingRows, PageHeader, StatusBadge } from "@/components/ui/page";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { localDayInput } from "@/lib/day-input";

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [wizardStep, setWizardStep] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [equipmentList, setEquipmentList] = useState<any[]>([]);
  const [supplies, setSupplies] = useState<any[]>([]);
  const [selectedEquipment, setSelectedEquipment] = useState<string[]>([]);
  const [equipmentHours, setEquipmentHours] = useState<Record<string, number>>({});
  const [selectedAttachments, setSelectedAttachments] = useState<Record<string, number>>({});
  const [form, setForm] = useState({ customerId: "", dueDate: "", notes: "", description: "", quantity: 1, rate: 0 });
  const [toDelete, setToDelete] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [issueResult, setIssueResult] = useState<{ title: string; message: string; tone: "success" | "warning" | "error"; canEmail?: boolean; invoiceId?: string } | null>(null);
  const [payTarget, setPayTarget] = useState<any>(null);
  const [payAmount, setPayAmount] = useState("");
  const [paying, setPaying] = useState(false);
  const [genJobId, setGenJobId] = useState("");
  const [generating, setGenerating] = useState(false);
  const [emailTarget, setEmailTarget] = useState<any>(null);
  const [emailTo, setEmailTo] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailing, setEmailing] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<any>(null);
  const [receiptTarget, setReceiptTarget] = useState<{ invoice: any; paymentId: string } | null>(null);
  const [sentReceiptIds, setSentReceiptIds] = useState<string[]>([]);
  const [receiptTo, setReceiptTo] = useState("");
  const [receipting, setReceipting] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [taxRate, setTaxRate] = useState(0.05);
  const [formError, setFormError] = useState("");
  const [editTarget, setEditTarget] = useState<any>(null);
  const [editLines, setEditLines] = useState<any[]>([]);
  const [editNotes, setEditNotes] = useState("");
  const [editDue, setEditDue] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");

  const openEdit = (inv: any) => {
    setEditTarget(inv);
    setEditLines((inv.lines || []).map((line: any) => {
      const description = line.description || "";
      const supply = supplies.find((item: any) => description.startsWith(item.name));
      const equipment = equipmentList.find((item: any) => description.startsWith(item.name));
      const kind = /attachment/i.test(description) ? "attachment" : supply ? "supply" : equipment ? "equipment" : "equipment";
      return {
        kind,
        description,
        quantity: line.quantity,
        rate: line.rate,
        unit: line.unit || (kind === "supply" ? "each" : "hours"),
        equipmentId: equipment?.id || "",
        supplyId: supply?.id || "",
      };
    }));
    setEditNotes(inv.notes || "");
    setEditDue(inv.dueDate ? localDayInput(inv.dueDate) : "");
    setEditError("");
  };

  const addEquipmentLine = () => {
    setEditLines([...editLines, { kind: "equipment", description: "", quantity: "", rate: 0, unit: "hours", equipmentId: "" }]);
  };

  const addSupplyLine = () => {
    setEditLines([...editLines, { kind: "supply", description: "", quantity: 1, rate: 0, unit: "each", supplyId: "" }]);
  };

  const chooseEquipment = (idx: number, equipmentId: string) => {
    const equipment = equipmentList.find((item: any) => item.id === equipmentId);
    const next = [...editLines];
    next[idx] = {
      ...next[idx],
      kind: "equipment",
      equipmentId,
      description: equipment ? `${equipment.name} (${equipment.unitNumber})` : "",
      rate: equipment?.hourlyRate || 0,
      unit: "hours",
    };
    setEditLines(next);
  };

  const chooseSupply = (idx: number, supplyId: string) => {
    const supply = supplies.find((item: any) => item.id === supplyId);
    const next = [...editLines];
    next[idx] = {
      ...next[idx],
      kind: "supply",
      supplyId,
      description: supply ? `${supply.name}${supply.category ? ` · ${supply.category}` : ""}` : "",
      rate: supply?.customerPrice || 0,
      unit: supply?.unit || "each",
    };
    setEditLines(next);
  };

  const addAttachmentLine = (equipmentId: string, attachment: any) => {
    setEditLines([
      ...editLines,
      {
        kind: "attachment",
        description: `${attachment.name}`,
        quantity: "",
        rate: attachment.rate || 0,
        unit: "hours",
        equipmentId,
        attachmentId: attachment.id,
      },
    ]);
  };

  const editSubtotal = editLines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.rate) || 0), 0);

  const [loadError, setLoadError] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
    const [inv, cust, jobRes, eqRes, settingsRes, supplyRes] = await Promise.all([
      fetch("/api/invoices").then((r) => r.json()),
      fetch("/api/customers").then((r) => r.json()),
      fetch("/api/jobs").then((r) => r.json()),
      fetch("/api/equipment").then((r) => r.json()),
      fetch("/api/settings").then((r) => r.json()),
      fetch("/api/supplies").then((r) => r.json()),
    ]);
    setInvoices(Array.isArray(inv) ? inv : []);
    setCustomers(Array.isArray(cust) ? cust.filter((customer: any) => !customer.archivedAt) : []);
    setJobs(Array.isArray(jobRes) ? jobRes : []);
    setEquipmentList(Array.isArray(eqRes) ? eqRes : []);
    setSupplies(Array.isArray(supplyRes) ? supplyRes.filter((item: any) => item.active !== false) : []);
    if (settingsRes?.taxRate != null) setTaxRate(Number(settingsRes.taxRate));
    setLoadError(!Array.isArray(inv));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const previewSubtotal = () => {
    const eq = equipmentList.find((e: any) => e.id === selectedEquipment[0]);
    const machine = (equipmentHours[selectedEquipment[0]] || 0) * (eq?.hourlyRate || 0);
    const atts = Object.entries(selectedAttachments).reduce((s, [id, hrs]) => {
      const att = eq?.attachments?.find((a: any) => a.id === id);
      return s + (hrs || 0) * (att?.rate || 0);
    }, 0);
    return machine + atts + (Number(form.rate) || 0);
  };

  const create = async () => {
    setFormError("");
    if (!form.customerId) {
      setFormError("Select a customer.");
      return;
    }
    const eq = equipmentList.find((e: any) => e.id === selectedEquipment[0]);
    const hours = equipmentHours[selectedEquipment[0]] || 0;
    if (selectedEquipment[0] && (!hours || hours <= 0)) {
      setFormError("Enter machine hours greater than zero.");
      return;
    }
    if (!selectedEquipment[0] && !(Number(form.rate) > 0)) {
      setFormError("Add equipment hours or other charges.");
      return;
    }

    const attachments = Object.entries(selectedAttachments)
      .filter(([, hrs]) => hrs && hrs > 0)
      .map(([id, hrs]) => ({ id, hours: hrs }));

    const otherCharges = Number(form.rate) > 0
      ? [{ description: "Fuel, supplies and other charges", amount: Number(form.rate) }]
      : [];

    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: form.customerId,
        dueDate: form.dueDate || null,
        notes: form.notes || form.description || null,
        jobId: genJobId || null,
        equipment: selectedEquipment[0] ? { id: selectedEquipment[0], hours } : null,
        attachments,
        otherCharges,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setFormError(data.error || "Could not create invoice.");
      return;
    }
    setShowForm(false);
    setWizardStep(1);
    setSelectedEquipment([]);
    setEquipmentHours({});
    setSelectedAttachments({});
    setForm({ customerId: "", dueDate: "", notes: "", description: "", quantity: 1, rate: 0 });
    setGenJobId("");
    load();
  };

  const pay = async () => {
    if (!payTarget || !payAmount) return;
    setPaying(true);
    const res = await fetch(`/api/invoices/${payTarget.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: Number(payAmount), method: "Manual" }),
    });
    const data = await res.json().catch(() => ({}));
    setPaying(false);
    if (!res.ok) {
      setIssueResult({ title: "Payment failed", message: data.error || "Could not record payment", tone: "error" });
      return;
    }
    const payment = [...(data.payments || [])].sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    setPayTarget(null);
    setPayAmount("");
    if (payment) {
      setReceiptTarget({ invoice: data, paymentId: payment.id });
      setReceiptTo(payTarget.customer?.email || "");
      setReceiptError("");
    }
    load();
  };

  const remove = async () => {
    if (!toDelete) return;
    setDeleting(true);
    await fetch(`/api/invoices/${toDelete.id}`, { method: "DELETE" });
    setDeleting(false);
    setToDelete(null);
    load();
  };

  const outstanding = invoices
    .filter((i) => i.status !== "Void" && i.status !== "Paid" && i.status !== "Draft")
    .reduce((s, i) => s + Math.max(0, i.total - i.amountPaid), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices"
        description="Bill completed work, record payments and keep track of who owes you."
        actions={
          <button onClick={() => setShowForm(true)} className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90">
            <Plus className="h-4 w-4" /> Create invoice
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Outstanding</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(outstanding)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Unpaid invoices</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{invoices.filter((i) => !["Paid", "Void", "Draft"].includes(i.status)).length}</p>
        </div>
        <div className="col-span-2 rounded-xl border border-border bg-card p-4 sm:col-span-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Drafts to review</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{invoices.filter((i) => i.status === "Draft").length}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-4">
        <span className="text-sm text-muted-foreground">Start from a job:</span>
        <select value={genJobId} onChange={(e) => setGenJobId(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm sm:flex-none">
          <option value="">Select job</option>
          {jobs.filter((j) => !j.invoice).map((j) => (
            <option key={j.id} value={j.id}>{j.title} – {j.customer?.name}</option>
          ))}
        </select>
        <button
          onClick={() => {
            if (!genJobId) return;
            const job = jobs.find((j) => j.id === genJobId);
            if (job) {
              setForm({
                ...form,
                customerId: job.customerId || "",
                description: job.title || "",
              });
              // Every machine on the job, with its hours if the job was already finished.
              const ids = [job.equipmentId, ...(job.machines || []).map((m: any) => m.equipmentId)].filter(Boolean) as string[];
              if (ids.length) {
                setSelectedEquipment(ids);
                const hours: Record<string, number> = {};
                if (job.equipmentId && job.actualHours != null) hours[job.equipmentId] = job.actualHours;
                for (const m of job.machines || []) if (m.hours != null) hours[m.equipmentId] = m.hours;
                setEquipmentHours(hours);
              }
              setWizardStep(1);
              setFormError("Enter the actual machine hours for this job before generating the invoice.");
            }
            setShowForm(true);
          }}
          disabled={!genJobId}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50"
        >
          Generate Invoice
        </button>
      </div>

      {showForm && (
        <Modal open={showForm} onClose={() => setShowForm(false)} title="Generate Invoice">
          <p className="mb-2 text-xs text-muted-foreground">Enter the work completed to calculate your invoice.</p>
          <div className="mb-4 h-1 w-full rounded bg-foreground/10">
            <div className="h-1 rounded bg-accent" style={{ width: `${(wizardStep / 3) * 100}%` }} />
          </div>
          <p className="mb-4 text-[11px] uppercase tracking-wide text-muted-foreground">Step {wizardStep} of 3</p>

          {wizardStep === 1 && (
            <div className="space-y-4">
              <div>
                <label className="text-xs font-medium">Customer</label>
                <select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
                  <option value="">Existing customer</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium">Which machine was used?</label>
                <select
                  value={selectedEquipment[0] || ""}
                  onChange={(e) => setSelectedEquipment(e.target.value ? [e.target.value] : [])}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  <option value="">Select machine</option>
                  {equipmentList.map((eq: any) => <option key={eq.id} value={eq.id}>{eq.name} ({eq.unitNumber})</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium">Machine hours worked</label>
                <input
                  type="number"
                  step="0.1"
                  value={selectedEquipment[0] ? (equipmentHours[selectedEquipment[0]] || "") : ""}
                  onChange={(e) => {
                    if (!selectedEquipment[0]) return;
                    setEquipmentHours({ ...equipmentHours, [selectedEquipment[0]]: Number(e.target.value) });
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="8"
                />
              </div>

              <div>
                <h4 className="text-sm font-semibold">Which attachments were used?</h4>
                <p className="mb-2 text-xs text-muted-foreground">Check each attachment used and enter its hours.</p>
                {selectedEquipment[0] ? (
                  <div className="space-y-2">
                    {(equipmentList.find((e: any) => e.id === selectedEquipment[0])?.attachments || []).length === 0 && (
                      <p className="text-xs text-muted-foreground">No attachments configured for this machine.</p>
                    )}
                    {(equipmentList.find((e: any) => e.id === selectedEquipment[0])?.attachments || []).map((att: any) => (
                      <label key={att.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedAttachments[att.id] !== undefined}
                            onChange={(e) => {
                              const next = { ...selectedAttachments };
                              if (e.target.checked) next[att.id] = 0;
                              else delete next[att.id];
                              setSelectedAttachments(next);
                            }}
                          />
                          <div>
                            <div>{att.name}</div>
                            {selectedAttachments[att.id] !== undefined && (
                              <div className="text-xs text-muted-foreground">Hours used · ${att.rate}/hour</div>
                            )}
                          </div>
                        </div>
                        {selectedAttachments[att.id] !== undefined && (
                          <input
                            type="number"
                            step="0.1"
                            value={selectedAttachments[att.id] || ""}
                            onChange={(e) => setSelectedAttachments({ ...selectedAttachments, [att.id]: Number(e.target.value) })}
                            className="w-16 rounded-full border border-border bg-background px-2 py-1 text-center text-sm"
                          />
                        )}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Select a machine to see its attachments.</p>
                )}
              </div>

              <div>
                <label className="text-xs font-medium">Fuel, supplies and other charges ($)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.rate || ""}
                  onChange={(e) => setForm({ ...form, rate: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="0"
                />
              </div>

              <div className="rounded-lg bg-emerald-500/10 p-3">
                <div className="text-xs text-muted-foreground">Subtotal before GST</div>
                <div className="text-xl font-semibold text-emerald-400">
                  ${previewSubtotal().toFixed(2)}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  GST at {(taxRate * 100).toFixed(1)}% will be added on save. Rates come from the selected equipment and attachments.
                </div>
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">Review</h3>
              <p className="text-sm">Customer: {customers.find((c) => c.id === form.customerId)?.name || "—"}</p>
              <p className="text-sm">Machine: {equipmentList.find((e: any) => e.id === selectedEquipment[0])?.name || "—"}</p>
              <p className="text-sm">Hours: {equipmentHours[selectedEquipment[0]] || 0}</p>
              <p className="font-medium">Subtotal: ${previewSubtotal().toFixed(2)}</p>
              <p className="font-medium">GST ({(taxRate * 100).toFixed(1)}%): ${(previewSubtotal() * taxRate).toFixed(2)}</p>
              <p className="font-semibold">Total: ${(previewSubtotal() * (1 + taxRate)).toFixed(2)}</p>
              {formError && <p className="text-sm text-red-400">{formError}</p>}
            </div>
          )}

          <div className="mt-6 flex justify-between">
            <button type="button" onClick={() => wizardStep > 1 ? setWizardStep(wizardStep - 1) : setShowForm(false)} className="rounded-lg border border-border px-4 py-2 text-sm">
              {wizardStep > 1 ? "Back / Job details" : "Cancel"}
            </button>
            {wizardStep < 2 ? (
              <button type="button" onClick={() => setWizardStep(2)} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">
                Review invoice →
              </button>
            ) : (
              <button type="button" onClick={create} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">
                Generate Invoice
              </button>
            )}
          </div>
        </Modal>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        {loading ? <LoadingRows /> : loadError ? <ErrorState message="We couldn't load your invoices." onRetry={load} /> : invoices.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No invoices yet"
            description="Finish a job on the Schedule page to create a draft invoice from its hours, or create one here. The AI assistant can also do it: “Finish the Smith job, we worked 6 hours”."
            action="Create invoice"
            onAction={() => setShowForm(true)}
          />
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Number</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Paid</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {invoices.map((inv) => (
                <>
                <tr key={inv.id} className="hover:bg-foreground/5">
                  <td className="px-4 py-3 font-medium">{inv.number}</td>
                  <td className="px-4 py-3">{inv.customer?.name}</td>
                  <td className="px-4 py-3">${inv.total.toFixed(2)}</td>
                  <td className="px-4 py-3">${inv.amountPaid.toFixed(2)}</td>
                  <td className="px-4 py-3"><StatusBadge status={inv.status} /></td>
                  <td className="px-4 py-3 text-right space-x-3">
                    <button
                      onClick={() => {
                        const frame = document.createElement("iframe");
                        frame.style.position = "fixed";
                        frame.style.right = "0";
                        frame.style.bottom = "0";
                        frame.style.width = "0";
                        frame.style.height = "0";
                        frame.style.border = "0";
                        frame.src = `/print/invoice/${inv.id}`;
                        document.body.appendChild(frame);
                        // The print page calls window.print() itself after the invoice loads
                        setTimeout(() => frame.remove(), 8000);
                      }}
                      className="text-xs text-accent hover:underline"
                    >
                      Print
                    </button>
                    <a
                      href={`/api/invoices/${inv.id}/pdf`}
                      className="text-xs text-accent hover:underline"
                    >
                      Download PDF
                    </a>
                    {inv.status === "Draft" && (
                      <button
                        onClick={async () => {
                          const res = await fetch(`/api/invoices/${inv.id}/issue`, { method: "POST" });
                          const data = await res.json();
                          if (!res.ok) {
                            setIssueResult({ title: "Could not issue invoice", message: data.error || "Issuance failed.", tone: "error" });
                            return;
                          }
                          if (data.email?.sent) {
                            setIssueResult({ title: "Invoice issued", message: "The invoice was issued and emailed successfully.", tone: "success" });
                          } else if (data.email?.skipped) {
                            setIssueResult({ title: "Invoice issued", message: `Issued. Email skipped: ${data.email.skipped}`, tone: "warning", canEmail: true, invoiceId: inv.id });
                          } else if (data.email?.failed) {
                            setIssueResult({ title: "Invoice issued", message: data.email.failed, tone: "error", canEmail: true, invoiceId: inv.id });
                          } else {
                            setIssueResult({ title: "Invoice issued", message: "The invoice was issued.", tone: "success" });
                          }
                          load();
                        }}
                        className="text-xs text-accent hover:underline"
                      >
                        Issue
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setEmailTarget(inv);
                        setEmailTo(inv.customer?.email || "");
                        setEmailSubject(`Invoice ${inv.number} from ${inv.organization?.name || "EquipmentAI"}`);
                        setEmailError("");
                      }}
                      className="text-xs text-accent hover:underline"
                    >
                      Email
                    </button>
                    {inv.status !== "Void" && (
                      <button
                        onClick={() => openEdit(inv)}
                        className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-foreground/5"
                      >
                        <Pencil className="mr-1 inline h-3.5 w-3.5" /> Edit
                      </button>
                    )}
                    {inv.status !== "Paid" && inv.status !== "Void" && (
                      <button onClick={() => { setPayTarget(inv); setPayAmount(""); }} className="text-xs text-accent">Record payment</button>
                    )}
                    {inv.payments?.length > 0 && (
                      <button
                        onClick={() => setHistoryTarget(historyTarget?.id === inv.id ? null : inv)}
                        className="rounded-lg border border-accent/40 px-3 py-1.5 text-xs text-accent hover:bg-accent/10"
                        aria-expanded={historyTarget?.id === inv.id}
                      >
                        {historyTarget?.id === inv.id ? "Hide payments ▴" : "Payments ▾"}
                      </button>
                    )}
                    <button onClick={() => setToDelete(inv)} className="text-muted-foreground hover:text-danger" aria-label={`Delete ${inv.number}`}><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
                {historyTarget?.id === inv.id && (
                  <tr>
                    <td colSpan={8} className="bg-background/40 px-4 py-3">
                      <div className="space-y-2">
                        <div className="text-xs font-medium text-muted-foreground">Payment history</div>
                        {(inv.payments || [])
                          .slice()
                          .sort((a: any, b: any) => new Date(b.paidAt || b.createdAt).getTime() - new Date(a.paidAt || a.createdAt).getTime())
                          .map((p: any) => {
                            const receipts = (p.emails || []).filter((e: any) => e.type === "RECEIPT");
                            const status = sentReceiptIds.includes(p.id) || receipts.some((e: any) => e.status === "Sent")
                              ? "Sent"
                              : receipts.some((e: any) => e.status === "Failed")
                                ? "Failed"
                                : "Not sent";
                            return (
                              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-3 py-2 text-sm">
                                <div>
                                  <div>${Number(p.amount).toFixed(2)} · {new Date(p.paidAt || p.createdAt).toLocaleDateString()}</div>
                                  <div className="text-xs text-muted-foreground">{p.method || "Payment"}{p.reference ? ` · ${p.reference}` : ""}</div>
                                  {p.notes && <div className="text-xs text-muted-foreground">{p.notes}</div>}
                                  <div className="text-xs text-muted-foreground">Receipt: {status}</div>
                                </div>
                                <button
                                  onClick={() => {
                                    setReceiptTarget({ invoice: inv, paymentId: p.id });
                                    setReceiptTo(inv.customer?.email || "");
                                    setReceiptError("");
                                  }}
                                  className="rounded-lg border border-border px-3 py-1.5 text-xs text-accent hover:bg-foreground/5"
                                >
                                  Email receipt
                                </button>
                              </div>
                            );
                          })}
                      </div>
                    </td>
                  </tr>
                )}
                </>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <ConfirmDialog
        open={!!toDelete}
        onClose={() => !deleting && setToDelete(null)}
        onConfirm={remove}
        title="Delete invoice?"
        description={toDelete ? `Permanently delete invoice ${toDelete.number}? This cannot be undone.` : ""}
        confirmLabel="Delete Invoice"
        loading={deleting}
      />

      <Modal open={!!issueResult} onClose={() => setIssueResult(null)} title={issueResult?.title || "Invoice"}>
        <div className="space-y-4">
          <p className={`text-sm ${issueResult?.tone === "error" ? "text-danger" : issueResult?.tone === "warning" ? "text-amber-400" : ""}`}>
            {issueResult?.message}
          </p>
          <div className="flex justify-end gap-2">
            {issueResult?.canEmail && issueResult.invoiceId && (
              <button
                onClick={() => {
                  const inv = invoices.find((i) => i.id === issueResult.invoiceId);
                  setIssueResult(null);
                  if (inv) {
                    setEmailTarget(inv);
                    setEmailTo(inv.customer?.email || "");
                    setEmailSubject(`Invoice ${inv.number} from ${inv.organization?.name || "EquipmentAI"}`);
                    setEmailError("");
                  }
                }}
                className="rounded border border-border px-4 py-2 text-sm"
              >
                Send email
              </button>
            )}
            <button onClick={() => setIssueResult(null)} className="rounded bg-accent px-4 py-2 text-sm text-accent-foreground">
              Done
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={!!editTarget} onClose={() => !savingEdit && setEditTarget(null)} title={`Edit ${editTarget?.number || "invoice"}`}>
        <div className="space-y-5">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Equipment</h3>
                <p className="text-xs text-muted-foreground">Add a machine and enter the hours worked.</p>
              </div>
              <button type="button" onClick={addEquipmentLine} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground">+ Add equipment</button>
            </div>
            {editLines.filter((line) => line.kind !== "supply" && line.kind !== "attachment").length === 0 && (
              <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">No equipment added.</p>
            )}
            {editLines.map((line, idx) => {
              if (line.kind === "supply" || line.kind === "attachment") return null;
              const equipment = equipmentList.find((item: any) => item.id === line.equipmentId);
              return (
                <div key={idx} className="space-y-2 rounded-lg border border-border bg-background/40 p-3">
                  <div className="flex items-center gap-2">
                    <select value={line.equipmentId || ""} onChange={(e) => chooseEquipment(idx, e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
                      <option value="">Select equipment</option>
                      {equipmentList.map((item: any) => (
                        <option key={item.id} value={item.id}>{item.name} ({item.unitNumber}) · ${item.hourlyRate}/hr</option>
                      ))}
                    </select>
                    <button type="button" onClick={() => setEditLines(editLines.filter((_, i) => i !== idx))} className="rounded-lg border border-border px-2 py-2 text-muted-foreground hover:text-danger">×</button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" step="0.1" value={line.quantity} onChange={(e) => { const next = [...editLines]; next[idx] = { ...next[idx], quantity: e.target.value }; setEditLines(next); }} className="rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Hours" />
                    <input type="number" step="0.01" value={line.rate} onChange={(e) => { const next = [...editLines]; next[idx] = { ...next[idx], rate: Number(e.target.value) }; setEditLines(next); }} className="rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Hourly rate" />
                  </div>
                  {equipment?.attachments?.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {equipment.attachments.map((attachment: any) => (
                        <button key={attachment.id} type="button" onClick={() => addAttachmentLine(equipment.id, attachment)} className="rounded-full border border-border px-3 py-1 text-xs text-accent">+ {attachment.name}</button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold">Attachments</h3>
              <p className="text-xs text-muted-foreground">Added from the equipment above.</p>
            </div>
            {editLines.filter((line) => line.kind === "attachment").length === 0 && (
              <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">No attachments added.</p>
            )}
            {editLines.map((line, idx) => line.kind !== "attachment" ? null : (
              <div key={idx} className="grid grid-cols-12 items-center gap-2 rounded-lg border border-border p-3">
                <div className="col-span-6 text-sm">{line.description}</div>
                <input type="number" step="0.1" value={line.quantity} onChange={(e) => { const next = [...editLines]; next[idx] = { ...next[idx], quantity: e.target.value }; setEditLines(next); }} className="col-span-2 rounded-lg border border-border bg-background px-2 py-2 text-sm" placeholder="Hours" />
                <input type="number" step="0.01" value={line.rate} onChange={(e) => { const next = [...editLines]; next[idx] = { ...next[idx], rate: Number(e.target.value) }; setEditLines(next); }} className="col-span-3 rounded-lg border border-border bg-background px-2 py-2 text-sm" placeholder="Rate" />
                <button type="button" onClick={() => setEditLines(editLines.filter((_, i) => i !== idx))} className="col-span-1 text-muted-foreground hover:text-danger">×</button>
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Supplies</h3>
                <p className="text-xs text-muted-foreground">Add fuel, materials, or other supplies from your list.</p>
              </div>
              <button type="button" onClick={addSupplyLine} className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-accent">+ Add supply</button>
            </div>
            {editLines.filter((line) => line.kind === "supply").length === 0 && (
              <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">No supplies added.</p>
            )}
            {editLines.map((line, idx) => line.kind !== "supply" ? null : (
              <div key={idx} className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex items-center gap-2">
                  <select value={line.supplyId || ""} onChange={(e) => chooseSupply(idx, e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
                    <option value="">Select supply</option>
                    {supplies.map((item: any) => (
                      <option key={item.id} value={item.id}>{item.name}{item.category ? ` · ${item.category}` : ""} · ${item.customerPrice}/{item.unit || "each"}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => setEditLines(editLines.filter((_, i) => i !== idx))} className="rounded-lg border border-border px-2 py-2 text-muted-foreground hover:text-danger">×</button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" step="0.1" value={line.quantity} onChange={(e) => { const next = [...editLines]; next[idx] = { ...next[idx], quantity: e.target.value }; setEditLines(next); }} className="rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Quantity" />
                  <input type="number" step="0.01" value={line.rate} onChange={(e) => { const next = [...editLines]; next[idx] = { ...next[idx], rate: Number(e.target.value) }; setEditLines(next); }} className="rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Price" />
                </div>
              </div>
            ))}
          </section>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Due date</label>
              <input type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Notes</label>
              <input value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Optional notes" />
            </div>
          </div>
          <div className="rounded-lg bg-emerald-500/10 p-3 text-sm">
            <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>${editSubtotal.toFixed(2)}</span></div>
            <div className="mt-1 flex justify-between text-muted-foreground"><span>GST ({(taxRate * 100).toFixed(1)}%)</span><span>${(editSubtotal * taxRate).toFixed(2)}</span></div>
            <div className="mt-2 flex justify-between font-semibold"><span>New total</span><span>${(editSubtotal * (1 + taxRate)).toFixed(2)}</span></div>
          </div>
          {editError && <p className="text-sm text-red-400">{editError}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setEditTarget(null)} className="rounded-lg border border-border px-4 py-2 text-sm">Cancel</button>
            <button
              disabled={savingEdit}
              onClick={async () => {
                if (!editTarget) return;
                const lines = editLines.filter((line) => line.description || line.equipmentId || line.supplyId);
                if (lines.length === 0) {
                  setEditError("Add equipment or a supply.");
                  return;
                }
                setSavingEdit(true);
                setEditError("");
                const res = await fetch(`/api/invoices/${editTarget.id}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ notes: editNotes, dueDate: editDue || null, lines }),
                });
                setSavingEdit(false);
                if (!res.ok) {
                  const data = await res.json().catch(() => ({}));
                  setEditError(data.error || "Could not save invoice.");
                  return;
                }
                setEditTarget(null);
                load();
              }}
              className="rounded-lg bg-accent px-4 py-2 text-sm text-accent-foreground disabled:opacity-50"
            >
              {savingEdit ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </Modal>
      <Modal open={!!payTarget} onClose={() => !paying && setPayTarget(null)} title="Record payment">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Invoice {payTarget?.number} · Balance ${(payTarget ? payTarget.total - payTarget.amountPaid : 0).toFixed(2)}</p>
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            placeholder="Amount"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setPayTarget(null)} className="rounded-lg border border-border px-4 py-2 text-sm">Cancel</button>
            <button onClick={pay} disabled={paying || !payAmount} className="rounded-lg bg-accent px-4 py-2 text-sm text-accent-foreground disabled:opacity-50">
              {paying ? "Saving…" : "Record"}
            </button>
          </div>
        </div>
      </Modal>
      <Modal open={!!receiptTarget} onClose={() => !receipting && setReceiptTarget(null)} title="Email receipt">
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Payment recorded. Review the recipient before sending the receipt. Nothing is sent until you confirm.</p>
          <input value={receiptTo} onChange={(e) => setReceiptTo(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          {receiptError && <p className="text-sm text-red-400">{receiptError}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setReceiptTarget(null)} className="rounded-lg border border-border px-4 py-2 text-sm">Skip</button>
            <button
              disabled={receipting || !receiptTo.includes("@")}
              onClick={async () => {
                if (!receiptTarget) return;
                setReceipting(true);
                setReceiptError("");
                const res = await fetch(`/api/invoices/${receiptTarget.invoice.id}/payments/${receiptTarget.paymentId}/receipt`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ to: receiptTo }),
                });
                const data = await res.json().catch(() => ({}));
                setReceipting(false);
                if (!res.ok) {
                  setReceiptError(data.error || "Could not send receipt");
                  return;
                }
                setSentReceiptIds((ids) => ids.includes(receiptTarget.paymentId) ? ids : [...ids, receiptTarget.paymentId]);
                setReceiptTarget(null);
                setEmailSuccess(true);
                setTimeout(() => setEmailSuccess(false), 3000);
              }}
              className="rounded-lg bg-accent px-4 py-2 text-sm text-accent-foreground disabled:opacity-50"
            >
              {receipting ? "Sending…" : "Send receipt"}
            </button>
          </div>
        </div>
      </Modal>
      <Modal open={!!emailTarget} onClose={() => !emailing && setEmailTarget(null)} title="Email invoice">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Send invoice {emailTarget?.number} to:
          </p>
          <input
            type="email"
            value={emailTo}
            onChange={(e) => setEmailTo(e.target.value)}
            placeholder="customer@example.com"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <input
            value={emailSubject}
            onChange={(e) => setEmailSubject(e.target.value)}
            placeholder="Subject"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          {emailError && (
            <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-400">
              {emailError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setEmailTarget(null)} className="rounded-lg border border-border px-4 py-2 text-sm">Cancel</button>
            <button
              onClick={async () => {
                if (!emailTo) return;
                setEmailing(true);
                setEmailError("");
                try {
                  const res = await fetch(`/api/invoices/${emailTarget.id}/email`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ to: emailTo, subject: emailSubject }),
                  });
                  const data = await res.json();
                  if (res.ok) {
                    setEmailTarget(null);
                    setEmailSuccess(true);
                    setTimeout(() => setEmailSuccess(false), 3000);
                  } else {
                    setEmailError(data.error || "Failed to send");
                  }
                } catch {
                  setEmailError("Failed to send. Check your connection and try again.");
                } finally {
                  setEmailing(false);
                }
              }}
              disabled={emailing || !emailTo}
              className="rounded-lg bg-accent px-4 py-2 text-sm text-accent-foreground disabled:opacity-50"
            >
              {emailing ? "Sending…" : "Send"}
            </button>
          </div>
        </div>
      </Modal>

      {emailSuccess && (
        <div className="fixed bottom-6 right-6 z-50 rounded-xl border border-accent/40 bg-card px-5 py-3 text-sm font-medium shadow-lg">
          Invoice sent
        </div>
      )}
    </div>
  );
}
