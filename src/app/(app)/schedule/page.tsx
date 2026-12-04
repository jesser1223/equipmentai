"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar as CalendarIcon } from "lucide-react";
import { EmptyState, ErrorState, LoadingRows, Notice, PageHeader } from "@/components/ui/page";
import { Pencil, Plus, Trash2, CheckCircle } from "lucide-react";
import { calculateJobCharges } from "@/lib/job-billing";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export default function SchedulePage() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [equipment, setEquipment] = useState<any[]>([]);
  const [taxRate, setTaxRate] = useState(0.05);
  const [showForm, setShowForm] = useState(false);
  const emptyForm = {
    title: "",
    description: "",
    customerId: "",
    equipmentId: "",
    startDate: "",
    endDate: "",
    location: "",
    street: "",
    city: "",
    province: "BC",
    postalCode: "",
    country: "Canada",
    notes: "",
    status: "Scheduled",
    actualHours: "",
    actualAttachmentHours: "",
    drivingHours: "",
    fuelLiters: "",
    fuelCost: "",
    completionNotes: "",
  };
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all");
  const [toComplete, setToComplete] = useState<any>(null);
  const [completeForm, setCompleteForm] = useState({
    actualHours: "",
    actualAttachmentHours: "",
    drivingHours: "",
    fuelLiters: "",
    fuelCost: "",
    completionNotes: "",
    attachments: [] as { id: string; name: string; rate: number; hours: string; used: boolean }[],
  });
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState("");
  const [toDelete, setToDelete] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const toDateInput = (value?: string | null) => {
    if (!value) return "";
    const date = new Date(value);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
    setShowForm(true);
  };

  const splitAddress = (value?: string | null) => {
    const parts = (value || "").split(",").map((part) => part.trim()).filter(Boolean);
    return {
      street: parts[0] || "",
      city: parts[1] || "",
      province: parts[2] || "BC",
      postalCode: parts[3] || "",
      country: parts[4] || "Canada",
    };
  };

  const openEdit = (job: any) => {
    setEditingId(job.id);
    setForm({
      title: job.title || "",
      description: "",
      customerId: job.customerId || "",
      equipmentId: job.equipmentId || "",
      startDate: toDateInput(job.startDate),
      endDate: toDateInput(job.endDate),
      location: job.location || "",
      ...splitAddress(job.location),
      notes: job.notes || "",
      status: job.status || "Scheduled",
      actualHours: job.actualHours != null ? String(job.actualHours) : "",
      actualAttachmentHours: job.actualAttachmentHours != null ? String(job.actualAttachmentHours) : "",
      drivingHours: job.drivingHours != null ? String(job.drivingHours) : "",
      fuelLiters: job.fuelLiters != null ? String(job.fuelLiters) : "",
      fuelCost: job.fuelCost != null ? String(job.fuelCost) : "",
      completionNotes: job.completionNotes || "",
    });
    setError("");
    setShowForm(true);
  };

  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const load = async () => {
    try {
      const [j, c, e, s] = await Promise.all([
        fetch("/api/jobs").then((r) => r.json()),
        fetch("/api/customers").then((r) => r.json()),
        fetch("/api/equipment").then((r) => r.json()),
        fetch("/api/settings").then((r) => r.json()).catch(() => ({})),
      ]);
      setLoadError(!Array.isArray(j));
      setJobs(Array.isArray(j) ? j : []);
      setCustomers(Array.isArray(c) ? c.filter((customer: any) => !customer.archivedAt) : []);
      setEquipment(Array.isArray(e) ? e : []);
      if (s?.taxRate != null) setTaxRate(Number(s.taxRate));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const selectedCustomer = customers.find((c) => c.id === form.customerId);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!form.title.trim() || !form.customerId) {
      setError("Job title and customer are required.");
      return;
    }
    if (!form.street.trim() || !form.city.trim()) {
      setError("Street address and city are required so the job can be placed on the map.");
      return;
    }
    const location = [form.street, form.city, form.province, form.postalCode, form.country]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(", ");
    setSaving(true);
    const res = await fetch(editingId ? `/api/jobs/${editingId}` : "/api/jobs", {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, location }),
    });
    setSaving(false);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "Could not save job");
      return;
    }
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
    load();
  };

  const handleComplete = async () => {
    if (!toComplete) return;
    const hours = Number(completeForm.actualHours);
    if (toComplete.equipmentId && (!completeForm.actualHours || isNaN(hours) || hours < 0)) {
      setCompleteError("Enter actual equipment hours (0 or more).");
      return;
    }
    const usedAtts = completeForm.attachments.filter(a => a.used);
    const attHours = usedAtts.reduce((sum, a) => sum + (Number(a.hours) || 0), 0);
    const attSummary = usedAtts.map(a => `${a.name}: ${a.hours || 0} hrs`).join("; ");
    const notes = [completeForm.completionNotes, attSummary ? `Attachments: ${attSummary}` : ""].filter(Boolean).join("\n");

    setCompleting(true);
    setCompleteError("");
    try {
      const res = await fetch(`/api/jobs/${toComplete.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actualHours: completeForm.actualHours ? hours : null,
          actualAttachmentHours: attHours || null,
          drivingHours: completeForm.drivingHours ? Number(completeForm.drivingHours) : null,
          fuelLiters: completeForm.fuelLiters ? Number(completeForm.fuelLiters) : null,
          fuelCost: completeForm.fuelCost ? Number(completeForm.fuelCost) : null,
          completionNotes: notes || null,
          attachments: usedAtts.map(a => ({ id: a.id, name: a.name, rate: a.rate, hours: Number(a.hours) || 0 })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCompleteError(data.error || "Could not complete job");
        return;
      }
      setToComplete(null);
      setCompleteForm({ actualHours: "", actualAttachmentHours: "", drivingHours: "", fuelLiters: "", fuelCost: "", completionNotes: "", attachments: [] });
      load();
    } catch {
      setCompleteError("Network error");
    } finally {
      setCompleting(false);
    }
  };
  const filtered = jobs.filter((j) => filterStatus === "all" || j.status === filterStatus);
  const upcoming = jobs.filter((j) => j.status === "Scheduled").length;
  const active = jobs.filter((j) => j.status === "In Progress").length;
  const completed = jobs.filter((j) => j.status === "Completed").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Schedule"
        description="Book jobs, assign machines, and mark work complete to bill it."
        actions={
          <button onClick={openCreate} className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90">
            <Plus className="h-4 w-4" /> Schedule a job
          </button>
        }
      />
      {notice && <Notice message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} />}

      <section>
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Schedule Overview</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-4"><div className="text-2xl font-semibold">{upcoming}</div><div className="text-xs text-muted-foreground">Upcoming</div></div>
          <div className="rounded-xl border border-border bg-card p-4"><div className="text-2xl font-semibold">{active}</div><div className="text-xs text-muted-foreground">Active</div></div>
          <div className="rounded-xl border border-border bg-card p-4"><div className="text-2xl font-semibold">{completed}</div><div className="text-xs text-muted-foreground">Completed</div></div>
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Filters</h2>
        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <option value="all">All statuses</option>
          <option value="Scheduled">Scheduled</option>
          <option value="In Progress">In Progress</option>
          <option value="Completed">Completed</option>
        </select>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Scheduled Jobs</h2>
        {loading ? (
          <div className="rounded-xl border border-border bg-card"><LoadingRows /></div>
        ) : loadError ? (
          <div className="rounded-xl border border-border bg-card"><ErrorState message="We couldn't load your jobs." onRetry={load} /></div>
        ) : jobs.length === 0 ? (
          <div className="rounded-xl border border-border bg-card">
            <EmptyState
              icon={CalendarIcon}
              title="No jobs scheduled yet"
              description={customers.length ? "Book your first job, or ask the AI assistant: “Book Smith tomorrow at 7 with the excavator”." : "Add a customer first, then book jobs for them."}
              action={customers.length ? "Schedule a job" : "Add a customer"}
              href={customers.length ? undefined : "/customers"}
              onAction={customers.length ? openCreate : undefined}
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">No jobs match the filter.</div>
        ) : (
          <div className="space-y-2">
            {filtered.map((j) => (
              <div key={j.id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="font-medium">{j.title}</div>
                  <div className="text-sm text-muted-foreground">{j.customer?.name || "No customer"} · {j.location || "No job-site address"}</div>
                  <div className="text-xs text-muted-foreground">
                    {j.startDate ? new Date(j.startDate).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) + (new Date(j.startDate).getHours() || new Date(j.startDate).getMinutes() ? ` at ${new Date(j.startDate).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })}` : "") : "Unscheduled"}
                    {j.endDate ? ` – ${new Date(j.endDate).toLocaleDateString()}` : ""}
                    {" · "}{j.status}
                    {j.equipment ? ` · ${j.equipment.name}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {j.invoice && (
                    <span className="rounded-full bg-success/10 px-2.5 py-1 text-xs text-success">Invoice {j.invoice.number}</span>
                  )}
                  {j.status !== "Completed" && (
                    <button
                      onClick={() => {
                        setCompleteError("");
                        const eq = equipment.find((e: any) => e.id === j.equipmentId);
                        const atts = (eq?.attachments || []).map((a: any) => ({
                          id: a.id,
                          name: a.name,
                          rate: a.rate || 0,
                          hours: "",
                          used: false,
                        }));
                        setCompleteForm({
                          actualHours: "",
                          actualAttachmentHours: "",
                          drivingHours: "",
                          fuelLiters: "",
                          fuelCost: "",
                          completionNotes: "",
                          attachments: atts,
                        });
                        setToComplete(j);
                      }}
                      className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-foreground/5"
                    >
                      <CheckCircle className="mr-1 inline h-3.5 w-3.5" /> Complete
                    </button>
                  )}
                  {j.status === "Completed" && !j.invoice && (
                    <button
                      onClick={async () => {
                        const res = await fetch(`/api/jobs/${j.id}/invoice-draft`, { method: "POST" });
                        const data = await res.json().catch(() => ({}));
                        if (res.ok) {
                          router.push("/invoices");
                        } else {
                          setNotice({ message: data.error || "Could not create the invoice draft.", tone: "error" });
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }
                      }}
                      className="rounded-lg bg-accent px-3 py-1.5 text-xs text-accent-foreground"
                    >
                      Create invoice draft
                    </button>
                  )}
                  <button onClick={() => openEdit(j)} className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-foreground/5">
                    <Pencil className="mr-1 inline h-3.5 w-3.5" /> Edit
                  </button>
                  <button onClick={() => { setDeleteError(""); setToDelete(j); }} className="text-muted-foreground hover:text-danger" title="Delete">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal open={showForm} onClose={() => { setShowForm(false); setEditingId(null); }} title={editingId ? "Edit Job" : "Schedule a Job"}>
        <form onSubmit={save} className="max-h-[70vh] space-y-5 overflow-y-auto pr-1">
          {error && <div className="rounded-lg bg-danger/15 px-3 py-2 text-sm text-danger">{error}</div>}

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Customer Information</h3>
            <label className="text-xs text-muted-foreground">Customer *</label>
            <select required value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm">
              <option value="">Select customer</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {selectedCustomer && (
              <p className="text-xs text-muted-foreground">{selectedCustomer.email || "No email"} · {selectedCustomer.phone || "No phone"}</p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Job Details</h3>
            <label className="text-xs text-muted-foreground">Job Title *</label>
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
            <label className="text-xs text-muted-foreground">Status</label>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm">
              <option>Scheduled</option>
              <option>In Progress</option>
              <option>Completed</option>
            </select>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Job Location</h3>
            <p className="text-[11px] text-muted-foreground">Fill each box. Street and city are required so the map can find the job.</p>
            <label className="text-xs text-muted-foreground">Street Address *</label>
            <input required value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} placeholder="123 Main St" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="text-xs text-muted-foreground">City *</label>
                <input required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Vancouver" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Province</label>
                <input value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} placeholder="BC" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="text-xs text-muted-foreground">Postal Code</label>
                <input value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} placeholder="V6B 1A1" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Country</label>
                <input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} placeholder="Canada" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Schedule</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="text-xs text-muted-foreground">Start Date</label>
                <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">End Date</label>
                <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Equipment and Assignments</h3>
            <label className="text-xs text-muted-foreground">Equipment</label>
            <select value={form.equipmentId} onChange={(e) => setForm({ ...form, equipmentId: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm">
              <option value="">None</option>
              {equipment.map((eq) => <option key={eq.id} value={eq.id}>{eq.name} ({eq.unitNumber})</option>)}
            </select>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Notes</h3>
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" rows={2} placeholder="Access instructions, timing notes…" />
          </section>

          {(form.status === "Completed" || form.actualHours || form.fuelCost) && (
            <section className="space-y-2 rounded-lg border border-border p-3">
              <h3 className="text-sm font-semibold">Actual Usage (for billing)</h3>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-muted-foreground">Actual Hours</label>
                  <input type="number" step="0.1" value={form.actualHours} onChange={(e) => setForm({ ...form, actualHours: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Attachment Hours</label>
                  <input type="number" step="0.1" value={form.actualAttachmentHours} onChange={(e) => setForm({ ...form, actualAttachmentHours: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Driving Hours</label>
                  <input type="number" step="0.1" value={form.drivingHours} onChange={(e) => setForm({ ...form, drivingHours: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Fuel Liters</label>
                  <input type="number" step="0.1" value={form.fuelLiters} onChange={(e) => setForm({ ...form, fuelLiters: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Fuel Cost ($)</label>
                  <input type="number" step="0.01" value={form.fuelCost} onChange={(e) => setForm({ ...form, fuelCost: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Completion Notes</label>
                <textarea value={form.completionNotes} onChange={(e) => setForm({ ...form, completionNotes: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" rows={2} />
              </div>
            </section>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => { setShowForm(false); setEditingId(null); }} className="rounded border border-border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={saving} className="rounded bg-accent px-4 py-2 text-sm text-accent-foreground disabled:opacity-50">
              {saving ? "Saving…" : editingId ? "Save Changes" : "Schedule Job"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={!!toComplete} onClose={() => setToComplete(null)} title="Complete Job">
        <div className="space-y-4">
          {completeError && <div className="rounded-lg bg-danger/15 px-3 py-2 text-sm text-danger">{completeError}</div>}

          <div className="text-sm">
            <div className="font-medium">{toComplete?.title}</div>
            {(() => {
              const eq = equipment.find((e: any) => e.id === toComplete?.equipmentId);
              return eq ? (
                <div className="text-xs text-muted-foreground">
                  {eq.name} · Rate: ${eq.hourlyRate || 0}/hour
                  {(!eq.hourlyRate || eq.hourlyRate <= 0) && <span className="text-amber-400"> (rate not set)</span>}
                </div>
              ) : <div className="text-xs text-muted-foreground">No equipment assigned</div>;
            })()}
          </div>

          <div>
            <label className="text-xs text-muted-foreground">Actual equipment hours *</label>
            <input type="number" step="0.1" min="0" value={completeForm.actualHours} onChange={(e) => setCompleteForm({ ...completeForm, actualHours: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" placeholder="0.0" />
          </div>

          {completeForm.attachments.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium text-muted-foreground">Attachments used</div>
              <div className="space-y-2">
                {completeForm.attachments.map((a, i) => (
                  <div key={a.id} className="flex items-center gap-2">
                    <input type="checkbox" checked={a.used} onChange={(e) => {
                      const next = [...completeForm.attachments];
                      next[i] = { ...a, used: e.target.checked };
                      setCompleteForm({ ...completeForm, attachments: next });
                    }} />
                    <div className="flex-1 text-sm">
                      {a.name}
                      <div className="text-[11px] text-muted-foreground">
                        Rate: ${a.rate || 0}/hour {a.rate <= 0 && <span className="text-amber-400">(not set)</span>}
                      </div>
                    </div>
                    {a.used && (
                      <input type="number" step="0.1" min="0" placeholder="hrs" value={a.hours} onChange={(e) => {
                        const next = [...completeForm.attachments];
                        next[i] = { ...a, hours: e.target.value };
                        setCompleteForm({ ...completeForm, attachments: next });
                      }} className="w-20 rounded border border-border bg-background px-2 py-1 text-sm" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Driving hours</label>
              <input type="number" step="0.1" min="0" value={completeForm.drivingHours} onChange={(e) => setCompleteForm({ ...completeForm, drivingHours: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Fuel cost ($)</label>
              <input type="number" step="0.01" min="0" value={completeForm.fuelCost} onChange={(e) => setCompleteForm({ ...completeForm, fuelCost: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground">Completion notes</label>
            <textarea value={completeForm.completionNotes} onChange={(e) => setCompleteForm({ ...completeForm, completionNotes: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" rows={2} placeholder="Optional work details" />
          </div>

          <div className="rounded-lg border border-border bg-background/50 p-3 text-sm">
            <div className="mb-2 text-xs font-medium text-muted-foreground">Estimated charges</div>
            {(() => {
              const eq = equipment.find((e: any) => e.id === toComplete?.equipmentId);
              const calc = calculateJobCharges({
                equipmentName: eq?.name,
                equipmentUnit: eq?.unitNumber,
                equipmentRate: eq?.hourlyRate,
                actualHours: Number(completeForm.actualHours) || 0,
                attachments: completeForm.attachments.filter(a => a.used).map(a => ({
                  id: a.id, name: a.name, rate: a.rate, hours: Number(a.hours) || 0,
                })),
                fuelCost: Number(completeForm.fuelCost) || 0,
                taxRate,
              });
              return (
                <div className="space-y-1 text-xs">
                  {calc.lines.map((l, i) => (
                    <div key={i} className="flex justify-between"><span>{l.description}</span><span>${l.amount.toFixed(2)}</span></div>
                  ))}
                  <div className="flex justify-between border-t border-border pt-1"><span>Subtotal</span><span>${calc.subtotal.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span>GST ({(taxRate * 100).toFixed(0)}%)</span><span>${calc.taxAmount.toFixed(2)}</span></div>
                  <div className="flex justify-between font-semibold text-sm"><span>Estimated total</span><span>${calc.total.toFixed(2)} CAD</span></div>
                  {calc.missing.length > 0 && <div className="mt-1 text-amber-400">Missing rate: {calc.missing.join(", ")}</div>}
                  <div className="mt-1 text-[10px] text-muted-foreground">Estimate only. Invoice stays Draft until reviewed.</div>
                </div>
              );
            })()}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setToComplete(null)} className="rounded border border-border px-4 py-2 text-sm">Cancel</button>
            <button type="button" onClick={handleComplete} disabled={completing} className="rounded bg-accent px-4 py-2 text-sm text-accent-foreground disabled:opacity-50">
              {completing ? "Saving…" : "Confirm Completion"}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        title="Delete job?"
        description={
          toDelete
            ? (toDelete.invoice || toDelete.status === "Completed"
                ? `Are you sure? This will permanently delete “${toDelete.title}” and any related invoice. This cannot be undone.`
                : `Permanently delete “${toDelete.title}”? This cannot be undone.`)
            : ""
        }
        confirmLabel="Delete Everything"
        loading={deleting}
        error={deleteError}
        onClose={() => { if (!deleting) { setToDelete(null); setDeleteError(""); } }}
        onConfirm={async () => {
          if (!toDelete) return;
          setDeleting(true);
          setDeleteError("");
          const needsForce = toDelete.invoice || toDelete.status === "Completed";
          const url = needsForce ? `/api/jobs/${toDelete.id}?force=true` : `/api/jobs/${toDelete.id}`;
          const res = await fetch(url, { method: "DELETE" });
          setDeleting(false);
          if (res.ok) {
            setToDelete(null);
            load();
          } else {
            const data = await res.json();
            setDeleteError(data.error || "Could not delete");
          }
        }}
      />
    </div>
  );
}
