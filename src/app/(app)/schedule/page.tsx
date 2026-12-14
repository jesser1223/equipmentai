"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Calendar as CalendarIcon } from "lucide-react";
import { EmptyState, ErrorState, LoadingRows, Notice, PageHeader, StatusBadge } from "@/components/ui/page";
import { RowActions, btn } from "@/components/ui/row-actions";
import { dateRange } from "@/lib/format";
import { Pencil, Plus, Trash2, CheckCircle, FileText, MapPin, Truck, List, CalendarDays, HardHat, Smartphone } from "lucide-react";
import Link from "next/link";
import { WeekBoard } from "@/components/week-board";
import { useOpenFromLink } from "@/lib/use-open-from-link";
import { homeArea, parseAddress } from "@/lib/address";
import { calculateJobCharges } from "@/lib/job-billing";
import { machinesOf } from "@/lib/job-machines";
import { crewOf, jobProfit, labourCharges, labourCost, type CrewMember } from "@/lib/crew";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export default function SchedulePage() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [equipment, setEquipment] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [taxRate, setTaxRate] = useState(0.05);
  const [showForm, setShowForm] = useState(false);
  const emptyForm = {
    title: "",
    description: "",
    customerId: "",
    equipmentIds: [""] as string[],
    machineHours: {} as Record<string, string>,
    crew: [] as { employeeId: string; included: boolean }[],
    crewHours: {} as Record<string, string>,
    startDate: "",
    endDate: "",
    location: "",
    street: "",
    city: "",
    province: "",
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
  // The company's own city and province (from Company settings), used as defaults for new jobs.
  const [home, setHome] = useState({ city: "", province: "", country: "Canada" });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all");
  const [view, setView] = useState<"list" | "week">("list");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (localStorage.getItem("schedule-view") === "week") setView("week");
  }, []);
  const pickView = (v: "list" | "week") => { setView(v); localStorage.setItem("schedule-view", v); };
  const [toComplete, setToComplete] = useState<any>(null);
  const [completeForm, setCompleteForm] = useState({
    actualHours: "",
    actualAttachmentHours: "",
    drivingHours: "",
    fuelLiters: "",
    fuelCost: "",
    completionNotes: "",
    machineHours: {} as Record<string, string>,
    attachments: [] as { id: string; name: string; rate: number; hours: string; used: boolean }[],
    crew: [] as (CrewMember & { hoursText: string; logged: boolean; note: string })[],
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
    setForm({ ...emptyForm, province: home.province, country: home.country });
    setError("");
    setShowForm(true);
  };

  const splitAddress = (value?: string | null) => {
    const a = parseAddress(value);
    return { ...a, province: a.province || (a.street ? "" : home.province), country: a.country || home.country };
  };

  const openEdit = (job: any) => {
    setEditingId(job.id);
    setForm({
      title: job.title || "",
      description: "",
      customerId: job.customerId || "",
      equipmentIds: [job.equipmentId || "", ...(job.machines || []).map((m: any) => m.equipmentId)],
      machineHours: Object.fromEntries((job.machines || []).map((m: any) => [m.equipmentId, m.hours != null ? String(m.hours) : ""])),
      crew: (job.crew || []).map((c: any) => ({ employeeId: c.employeeId, included: c.included })),
      crewHours: Object.fromEntries((job.crew || []).map((c: any) => [c.employeeId, c.hours != null ? String(c.hours) : ""])),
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
      const [j, c, e, s, emp] = await Promise.all([
        fetch("/api/jobs").then((r) => r.json()),
        fetch("/api/customers").then((r) => r.json()),
        fetch("/api/equipment").then((r) => r.json()),
        fetch("/api/settings").then((r) => r.json()).catch(() => ({})),
        fetch("/api/employees").then((r) => r.json()).catch(() => []),
      ]);
      setEmployees(Array.isArray(emp) ? emp : []);
      setLoadError(!Array.isArray(j));
      setJobs(Array.isArray(j) ? j : []);
      setCustomers(Array.isArray(c) ? c.filter((customer: any) => !customer.archivedAt) : []);
      setEquipment(Array.isArray(e) ? e : []);
      if (s?.taxRate != null) setTaxRate(Number(s.taxRate));
      setHome(homeArea(s?.address));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const selectedCustomer = customers.find((c) => c.id === form.customerId);
  const editingJob = editingId ? jobs.find((j) => j.id === editingId) : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!form.title.trim() || !form.customerId) {
      setError("Job title and customer are required.");
      return;
    }
    // The address is optional, but a street with no city (or the other way round) can't be put on the map.
    if (!!form.street.trim() !== !!form.city.trim()) {
      setError("Enter both a street address and a city, or leave both empty.");
      return;
    }
    const location = form.street.trim()
      ? [form.street, form.city, form.province, form.postalCode, form.country].map((part) => part.trim()).filter(Boolean).join(", ")
      : "";
    const equipmentIds = form.equipmentIds.filter(Boolean);
    if (form.equipmentIds.length > 1 && !form.equipmentIds[0]) {
      setError("Pick the main machine first, or remove the empty machine rows.");
      return;
    }
    setSaving(true);
    const res = await fetch(editingId ? `/api/jobs/${editingId}` : "/api/jobs", {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        location,
        equipmentIds,
        machineHours: editingJob?.status === "Completed" ? form.machineHours : undefined,
        crewHours: editingJob?.status === "Completed" ? form.crew.map((c) => ({ employeeId: c.employeeId, hours: form.crewHours[c.employeeId] ?? "" })) : undefined,
      }),
    });
    setSaving(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Could not save job");
      return;
    }
    if (data.notice) setNotice({ message: data.notice, tone: "success" });
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
    load();
  };

  const handleComplete = async () => {
    if (!toComplete) return;
    const hours = Number(completeForm.actualHours);
    if (toComplete.equipmentId && (!completeForm.actualHours || isNaN(hours) || hours < 0)) {
      setCompleteError("Enter the main machine's hours (0 or more).");
      return;
    }
    const extras = machinesOf(toComplete).filter((m) => !m.primary);
    for (const m of extras) {
      const h = Number(completeForm.machineHours[m.equipmentId]);
      if (completeForm.machineHours[m.equipmentId] === undefined || completeForm.machineHours[m.equipmentId] === "" || isNaN(h) || h < 0) {
        setCompleteError(`Enter the hours for ${m.name} (0 if it wasn't used).`);
        return;
      }
    }
    for (const c of completeForm.crew) {
      const h = Number(c.hoursText);
      if (c.hoursText === "" || isNaN(h) || h < 0) {
        setCompleteError(`Enter ${c.name}'s hours (0 if they didn't work).`);
        return;
      }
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
          machines: extras.map((m) => ({ equipmentId: m.equipmentId, hours: Number(completeForm.machineHours[m.equipmentId]) || 0 })),
          crew: completeForm.crew.map((c) => ({ employeeId: c.employeeId, hours: Number(c.hoursText) || 0, included: c.included })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCompleteError(data.error || "Could not complete job");
        return;
      }
      setToComplete(null);
      setCompleteForm({ actualHours: "", actualAttachmentHours: "", drivingHours: "", fuelLiters: "", fuelCost: "", completionNotes: "", machineHours: {}, attachments: [], crew: [] });
      load();
    } catch {
      setCompleteError("Network error");
    } finally {
      setCompleting(false);
    }
  };
  const filtered = jobs.filter((j) => filterStatus === "all" || j.status === filterStatus);
  const tabs = [
    { id: "all", label: "All", count: jobs.length },
    { id: "Scheduled", label: "Scheduled", count: jobs.filter((j) => j.status === "Scheduled").length },
    { id: "In Progress", label: "In progress", count: jobs.filter((j) => j.status === "In Progress").length },
    { id: "Completed", label: "Completed", count: jobs.filter((j) => j.status === "Completed").length },
  ];

  const openFinish = (j: any) => {
    setCompleteError("");
    // Attachments of every machine on the job.
    const ids = machinesOf(j).map((m) => m.equipmentId);
    const atts = equipment.filter((e: any) => ids.includes(e.id)).flatMap((e: any) => e.attachments || []).map((a: any) => ({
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
      machineHours: {},
      attachments: atts,
      // Hours the crew logged themselves in the crew app are filled in, ready to check.
      crew: crewOf(j).map((c) => {
        const row = (j.crew || []).find((x: any) => x.employeeId === c.employeeId);
        return { ...c, hoursText: c.hours != null ? String(c.hours) : "", logged: !!row?.hoursLoggedAt, note: row?.crewNote || "" };
      }),
    });
    setToComplete(j);
  };

  const draftInvoice = async (j: any) => {
    const res = await fetch(`/api/jobs/${j.id}/invoice-draft`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      router.push("/invoices");
    } else {
      setNotice({ message: data.error || "Could not create the invoice draft.", tone: "error" });
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };


  // Opened from the setup guide: /schedule?new=1 opens "Schedule a job" once customers and machines have loaded.
  useOpenFromLink(openCreate, !loading);

  // Opened from the phone "Today" card: /schedule?finish=<job id> opens that job's finish form.
  const finishFromLink = useRef(false);
  useEffect(() => {
    if (loading || finishFromLink.current) return;
    const id = new URLSearchParams(window.location.search).get("finish");
    if (!id) return;
    finishFromLink.current = true;
    const job = jobs.find((x) => x.id === id && x.status !== "Completed");
    window.history.replaceState(null, "", "/schedule");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (job) openFinish(job);
  }, [loading, jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-6">
      <PageHeader
        title="Schedule"
        description="Book jobs, assign machines, and mark work complete to bill it."
        actions={
          <button onClick={openCreate} className={btn.pagePrimary}>
            <Plus className="h-4 w-4" /> Schedule a job
          </button>
        }
      />
      {notice && <Notice message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} />}

      {jobs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
        {view === "list" ? (
        <div role="tablist" aria-label="Filter jobs by status" className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1 sm:inline-flex">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={filterStatus === t.id}
              onClick={() => setFilterStatus(t.id)}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                filterStatus === t.id ? "bg-foreground/[0.08] text-foreground" : "text-muted hover:text-foreground"
              }`}
            >
              {t.label}
              <span className={`rounded-full px-1.5 text-xs tabular-nums ${filterStatus === t.id ? "bg-accent/20 text-accent" : "bg-foreground/[0.06] text-muted-foreground"}`}>{t.count}</span>
            </button>
          ))}
        </div>
        ) : <p className="text-sm text-muted">Each row is a machine. Gaps are days it&rsquo;s free to book.</p>}
          <div className="inline-flex rounded-xl border border-border bg-card p-1" role="group" aria-label="Schedule view">
            {(["list", "week"] as const).map((v) => (
              <button key={v} onClick={() => pickView(v)} aria-pressed={view === v}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${view === v ? "bg-foreground/[0.08] text-foreground" : "text-muted hover:text-foreground"}`}>
                {v === "list" ? <List className="h-4 w-4" /> : <CalendarDays className="h-4 w-4" />}
                {v === "list" ? "List" : "Week"}
              </button>
            ))}
          </div>
        </div>
      )}

      {view === "week" && jobs.length > 0 && !loading ? (
        <WeekBoard jobs={jobs} equipment={equipment} onOpen={(j) => openEdit(j)} />
      ) : (
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {loading ? (
          <LoadingRows />
        ) : loadError ? (
          <ErrorState message="We couldn't load your jobs." onRetry={load} />
        ) : jobs.length === 0 ? (
          <EmptyState
            icon={CalendarIcon}
            title="No jobs scheduled yet"
            description={customers.length ? "Book your first job, or ask the AI assistant: “Book Smith tomorrow at 7 with the excavator”." : "Add a customer first, then book jobs for them."}
            action={customers.length ? "Schedule a job" : "Add a customer"}
            href={customers.length ? undefined : "/customers"}
            onAction={customers.length ? openCreate : undefined}
          />
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No {filterStatus.toLowerCase()} jobs.</div>
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((j) => {
              const start = j.startDate ? new Date(j.startDate) : null;
              const machines = machinesOf(j);
              return (
                <li key={j.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
                  <div className="flex min-w-0 flex-1 items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-background leading-none" aria-hidden>
                      {start ? (
                        <>
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-accent">{start.toLocaleDateString("en-CA", { month: "short" }).replace(".", "")}</span>
                          <span className="mt-1 text-lg font-semibold tabular-nums">{start.getDate()}</span>
                        </>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">TBD</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{j.title}</span>
                        <StatusBadge status={j.status} />
                        {j.invoice && <span className="text-xs text-success">Invoice {j.invoice.number}</span>}
                      </div>
                      <div className="mt-0.5 truncate text-sm text-muted">
                        {j.customer?.name || "No customer"}
                        <span className="text-muted-foreground"> · {dateRange(j.startDate, j.endDate)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {machines.length > 0 ? (
                          <span className="inline-flex items-center gap-1"><Truck className="h-3.5 w-3.5" />{machines.map((m) => m.name).join(", ")}</span>
                        ) : (
                          <span className="text-warning">No machine assigned</span>
                        )}
                        {(j.crew || []).length > 0 && (
                          <span className="inline-flex items-center gap-1" title={j.status !== "Completed" && j.crew.some((c: any) => c.hoursLoggedAt) ? "Hours logged by the crew on their phone. They fill in when you finish the job." : undefined}>
                            <HardHat className="h-3.5 w-3.5" />
                            {j.crew.map((c: any) => c.employee?.name + (j.status !== "Completed" && c.hoursLoggedAt && c.hours != null ? ` (${c.hours} h logged)` : "")).join(", ")}
                          </span>
                        )}
                        {j.location && <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{j.location}</span></span>}
                      </div>
                    </div>
                  </div>
                  <RowActions
                    label={`More actions for ${j.title}`}
                    primary={
                      j.status !== "Completed" ? <button onClick={() => openFinish(j)} className={btn.secondary}><CheckCircle className="h-3.5 w-3.5" /> Finish job</button>
                      : !j.invoice ? <button onClick={() => draftInvoice(j)} className={btn.primary}><FileText className="h-3.5 w-3.5" /> Create invoice</button>
                      : null
                    }
                    items={[
                      { label: "Edit job", icon: Pencil, onClick: () => openEdit(j) },
                      { label: "Delete job", icon: Trash2, onClick: () => { setDeleteError(""); setToDelete(j); }, danger: true },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
      )}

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
              {editingJob?.status === "Completed" && <option>Completed</option>}
            </select>
            {editingJob?.status !== "Completed" && (
              <p className="text-[11px] text-muted-foreground">To complete a job, use “Finish job” on the schedule so the hours are recorded and the hour meters update.</p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Job Location</h3>
            <p className="text-[11px] text-muted-foreground">Optional. Add a street and city so the job shows on the map.</p>
            <label className="text-xs text-muted-foreground">Street Address</label>
            <input value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} placeholder="Street address" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="text-xs text-muted-foreground">City</label>
                <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder={home.city || "City"} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Province</label>
                <input value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} placeholder={home.province || "ON"} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="text-xs text-muted-foreground">Postal Code</label>
                <input value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} placeholder="Postal code" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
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
            {form.equipmentIds.map((mid, i) => (
              <div key={i}>
                <label className="text-xs text-muted-foreground">{i === 0 ? "Main machine" : `Machine ${i + 1}`}</label>
                <div className="flex gap-2">
                  <select
                    value={mid}
                    onChange={(e) => {
                      const next = [...form.equipmentIds];
                      next[i] = e.target.value;
                      setForm({ ...form, equipmentIds: next });
                    }}
                    className="w-full rounded border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value="">{i === 0 ? "None" : "Select a machine"}</option>
                    {equipment
                      .filter((eq) => eq.id === mid || !form.equipmentIds.includes(eq.id))
                      .map((eq) => <option key={eq.id} value={eq.id}>{eq.name} ({eq.unitNumber})</option>)}
                  </select>
                  {i > 0 && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, equipmentIds: form.equipmentIds.filter((_, k) => k !== i) })}
                      className="rounded border border-border px-2 text-muted-foreground hover:text-danger"
                      aria-label="Remove this machine"
                      title="Remove this machine"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {form.equipmentIds.length < equipment.length && (
              <button
                type="button"
                onClick={() => setForm({ ...form, equipmentIds: [...form.equipmentIds, ""] })}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Add another machine
              </button>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Crew</h3>
            {employees.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No employees yet. <Link href="/employees?new=1" className="font-medium text-accent hover:underline">Add your crew</Link> to put people on jobs and bill their hours.
              </p>
            ) : (
              <>
                {form.crew.length === 0 && <p className="text-xs text-muted-foreground">Nobody on this job yet.</p>}
                {form.crew.map((c) => {
                  const e = employees.find((x) => x.id === c.employeeId);
                  return (
                    <div key={c.employeeId} className="flex items-center gap-3 rounded border border-border px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{e?.name || "Employee"}</div>
                        <div className="text-[11px] text-muted-foreground">{[e?.title, e?.chargeRate ? `$${e.chargeRate}/hr billed` : "no charge rate"].filter(Boolean).join(" · ")}</div>
                      </div>
                      <label className="flex shrink-0 items-center gap-1.5 text-xs" title="Their time is already in the machine's hourly rate, so it isn't billed separately">
                        <input type="checkbox" checked={c.included} onChange={(ev) => setForm({ ...form, crew: form.crew.map((x) => x.employeeId === c.employeeId ? { ...x, included: ev.target.checked } : x) })} />
                        In machine rate
                      </label>
                      <button type="button" onClick={() => setForm({ ...form, crew: form.crew.filter((x) => x.employeeId !== c.employeeId) })} className="rounded p-1 text-muted-foreground hover:text-danger" aria-label={`Take ${e?.name || "them"} off this job`} title="Take off this job">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
                {employees.some((e) => e.active && !form.crew.some((c) => c.employeeId === e.id)) && (
                  <select
                    value=""
                    onChange={(ev) => {
                      const e = employees.find((x) => x.id === ev.target.value);
                      if (e) setForm({ ...form, crew: [...form.crew, { employeeId: e.id, included: !!e.includedByDefault }] });
                    }}
                    className="w-full rounded border border-dashed border-border bg-background px-3 py-2 text-sm text-muted"
                    aria-label="Add someone to the crew"
                  >
                    <option value="">+ Add someone to the crew</option>
                    {employees.filter((e) => e.active && !form.crew.some((c) => c.employeeId === e.id)).map((e) => (
                      <option key={e.id} value={e.id}>{e.name}{e.title ? ` (${e.title})` : ""}</option>
                    ))}
                  </select>
                )}
              </>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Notes</h3>
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" rows={2} placeholder="Access instructions, timing notes…" />
          </section>

          {editingJob?.status === "Completed" && form.status === "Completed" && (
            <section className="space-y-2 rounded-lg border border-border p-3">
              <h3 className="text-sm font-semibold">Actual Usage (for billing)</h3>
              <p className="text-[11px] text-muted-foreground">Changing hours here also corrects each machine's hour meter. An invoice that already exists is not changed.</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-muted-foreground">{form.equipmentIds.filter(Boolean).length > 1 ? "Main machine hours" : "Actual Hours"}</label>
                  <input type="number" step="0.1" value={form.actualHours} onChange={(e) => setForm({ ...form, actualHours: e.target.value })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                </div>
                {form.equipmentIds.slice(1).filter((mid) => mid && editingJob?.machines?.some((m: any) => m.equipmentId === mid)).map((mid) => (
                  <div key={mid}>
                    <label className="text-xs text-muted-foreground">{equipment.find((eq) => eq.id === mid)?.name || "Machine"} hours</label>
                    <input type="number" step="0.1" min="0" value={form.machineHours[mid] ?? ""} onChange={(e) => setForm({ ...form, machineHours: { ...form.machineHours, [mid]: e.target.value } })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                  </div>
                ))}
                {form.crew.filter((c) => editingJob?.crew?.some((x: any) => x.employeeId === c.employeeId)).map((c) => (
                  <div key={c.employeeId}>
                    <label className="text-xs text-muted-foreground">{employees.find((e) => e.id === c.employeeId)?.name || "Crew"} hours</label>
                    <input type="number" step="0.25" min="0" value={form.crewHours[c.employeeId] ?? ""} onChange={(e) => setForm({ ...form, crewHours: { ...form.crewHours, [c.employeeId]: e.target.value } })} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" />
                  </div>
                ))}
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

      <Modal open={!!toComplete} onClose={() => setToComplete(null)} title="Finish job">
        <div className="space-y-4">
          {completeError && <div className="rounded-lg bg-danger/15 px-3 py-2 text-sm text-danger">{completeError}</div>}

          <div className="text-sm">
            <div className="font-medium">{toComplete?.title}</div>
            {toComplete && !machinesOf(toComplete).length && <div className="text-xs text-muted-foreground">No machine on this job. Log attachment hours below if any were used.</div>}
          </div>

          {toComplete && machinesOf(toComplete).map((m) => (
            <div key={m.equipmentId}>
              <label className="text-xs text-muted-foreground">
                {m.name} hours * <span className="text-muted-foreground/80">· ${m.rate || 0}/hour</span>
                {!m.rate && <span className="text-amber-400"> (rate not set)</span>}
              </label>
              <input
                type="number" step="0.1" min="0" placeholder="0.0"
                value={m.primary ? completeForm.actualHours : completeForm.machineHours[m.equipmentId] ?? ""}
                onChange={(e) => m.primary
                  ? setCompleteForm({ ...completeForm, actualHours: e.target.value })
                  : setCompleteForm({ ...completeForm, machineHours: { ...completeForm.machineHours, [m.equipmentId]: e.target.value } })}
                className="w-full rounded border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
          ))}

          {completeForm.crew.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium text-muted-foreground">Crew hours *</div>
              <div className="space-y-2">
                {completeForm.crew.map((c, i) => (
                  <div key={c.employeeId} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1 text-sm">
                      {c.name}
                      <div className="text-[11px] text-muted-foreground">
                        {c.included ? "In machine rate (not billed)" : c.chargeRate > 0 ? `$${c.chargeRate}/hour billed` : <span className="text-amber-400">No charge rate set</span>}
                        {c.logged && <span className="ml-1 inline-flex items-center gap-0.5 text-accent"><Smartphone className="h-3 w-3" /> logged by {c.name.split(" ")[0]}</span>}
                      </div>
                      {c.note && <div className="mt-0.5 text-[11px] italic text-muted">&ldquo;{c.note}&rdquo;</div>}
                    </div>
                    <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground" title="Their time is already in the machine's hourly rate">
                      <input type="checkbox" checked={c.included} onChange={(e) => {
                        const next = [...completeForm.crew];
                        next[i] = { ...c, included: e.target.checked };
                        setCompleteForm({ ...completeForm, crew: next });
                      }} />
                      In rate
                    </label>
                    <input type="number" step="0.25" min="0" placeholder="hrs" aria-label={`${c.name}'s hours`} value={c.hoursText} onChange={(e) => {
                      const next = [...completeForm.crew];
                      next[i] = { ...c, hoursText: e.target.value };
                      setCompleteForm({ ...completeForm, crew: next });
                    }} className="w-20 rounded border border-border bg-background px-2 py-1 text-sm" />
                  </div>
                ))}
              </div>
            </div>
          )}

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
              const ms = toComplete ? machinesOf(toComplete) : [];
              const crewNow: CrewMember[] = completeForm.crew.map((c) => ({ ...c, hours: Number(c.hoursText) || 0 }));
              const main = ms.find((m) => m.primary);
              const calc = calculateJobCharges({
                equipmentName: main?.name,
                equipmentUnit: main?.unitNumber ?? undefined,
                equipmentRate: main?.rate ?? undefined,
                actualHours: Number(completeForm.actualHours) || 0,
                extraMachines: ms.filter((m) => !m.primary).map((m) => ({
                  name: m.name, unit: m.unitNumber ?? undefined, rate: m.rate || 0, hours: Number(completeForm.machineHours[m.equipmentId]) || 0,
                })),
                attachments: completeForm.attachments.filter(a => a.used).map(a => ({
                  id: a.id, name: a.name, rate: a.rate, hours: Number(a.hours) || 0,
                })),
                labour: labourCharges(crewNow).labour,
                fuelCost: Number(completeForm.fuelCost) || 0,
                taxRate,
              });
              const wages = labourCost(crewNow);
              const profit = jobProfit(calc.subtotal, crewNow, Number(completeForm.fuelCost) || 0);
              return (
                <div className="space-y-1 text-xs">
                  {calc.lines.map((l, i) => (
                    <div key={i} className="flex justify-between"><span>{l.description}</span><span>${l.amount.toFixed(2)}</span></div>
                  ))}
                  <div className="flex justify-between border-t border-border pt-1"><span>Subtotal</span><span>${calc.subtotal.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span>GST ({(taxRate * 100).toFixed(0)}%)</span><span>${calc.taxAmount.toFixed(2)}</span></div>
                  <div className="flex justify-between font-semibold text-sm"><span>Estimated total</span><span>${calc.total.toFixed(2)} CAD</span></div>
                  {calc.missing.length > 0 && <div className="mt-1 text-amber-400">Missing rate: {calc.missing.join(", ")}</div>}
                  {completeForm.crew.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-border pt-2">
                      <div className="flex justify-between text-muted-foreground"><span>Crew wages (your cost)</span><span>−${wages.toFixed(2)}</span></div>
                      {Number(completeForm.fuelCost) > 0 && <div className="flex justify-between text-muted-foreground"><span>Fuel (your cost)</span><span>−${(Number(completeForm.fuelCost) || 0).toFixed(2)}</span></div>}
                      {profit != null && <div className={`flex justify-between font-semibold ${profit < 0 ? "text-danger" : "text-success"}`}><span>Estimated profit (before tax)</span><span>${profit.toFixed(2)}</span></div>}
                    </div>
                  )}
                  <div className="mt-1 text-[10px] text-muted-foreground">Estimate only. Invoice stays Draft until reviewed.</div>
                </div>
              );
            })()}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setToComplete(null)} className="rounded border border-border px-4 py-2 text-sm">Cancel</button>
            <button type="button" onClick={handleComplete} disabled={completing} className="rounded bg-accent px-4 py-2 text-sm text-accent-foreground disabled:opacity-50">
              {completing ? "Saving…" : "Finish job"}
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
