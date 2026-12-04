"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, Search, Trash2, Pencil, Truck } from "lucide-react";
import { EmptyState, ErrorState, LoadingRows, Notice, PageHeader, toneOf } from "@/components/ui/page";
import { Modal } from "@/components/ui/modal";
import { EquipmentForm } from "@/components/equipment-form";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Equipment = {
  id: string;
  name: string;
  category: string;
  unitNumber: string;
  status: string;
  location: string | null;
  hourlyRate: number;
  dailyRate: number;
  serviceStatus?: "Overdue" | "Due soon" | "Current" | "Not configured";
  hourMeter?: number | null;
  photoUrl?: string | null;
  photoSource?: string | null;
  photoPhotographer?: string | null;
  photoPhotographerUrl?: string | null;
  photoSourceUrl?: string | null;
};

const statusStyles: Record<string, string> = {
  Available: "bg-emerald-500/15 text-emerald-400",
  "In Use": "bg-cyan-500/15 text-cyan-400",
  Maintenance: "bg-red-500/15 text-red-400",
  Inactive: "bg-slate-500/15 text-slate-400",
};

const serviceStyles: Record<string, string> = {
  Overdue: "bg-red-500/15 text-red-400",
  "Due soon": "bg-amber-500/15 text-amber-400",
  Current: "bg-emerald-500/15 text-emerald-400",
  "Not configured": "bg-slate-500/15 text-slate-400",
};

export default function EquipmentPage() {
  const [items, setItems] = useState<Equipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [toast, setToast] = useState("");

  const [docTarget, setDocTarget] = useState<Equipment | null>(null);
  const [docToDelete, setDocToDelete] = useState<any>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<{ id: string; name: string; equipmentId: string } | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [docName, setDocName] = useState("");
  const [docCategory, setDocCategory] = useState("Other");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docError, setDocError] = useState("");
  const [docSuccess, setDocSuccess] = useState("");
  const [docBusy, setDocBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [toDelete, setToDelete] = useState<Equipment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [loadError, setLoadError] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/equipment");
      const data = await res.json();
      setLoadError(!res.ok);
      setItems(Array.isArray(data) ? data : []);
    } catch {
      setItems([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = items.filter(
    (i) =>
      i.name.toLowerCase().includes(query.toLowerCase()) ||
      i.unitNumber.toLowerCase().includes(query.toLowerCase()) ||
      (i.location || "").toLowerCase().includes(query.toLowerCase())
  );

  const handleSave = async (data: any) => {
    const url = editing ? `/api/equipment/${editing.id}` : "/api/equipment";
    const method = editing ? "PATCH" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Save failed");
    }
    const saved = await res.json();
    if (data.selectedPhotoId && saved.id) {
      await fetch(`/api/equipment/${saved.id}/photo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: data.selectedPhotoId }),
      });
    }
    setModalOpen(false);
    setEditing(null);
    setToast(editing ? "Equipment updated" : "Equipment saved");
    setTimeout(() => setToast(""), 2500);
    load();
  };

  const openDocs = async (eq: Equipment) => {
    if (docTarget?.id === eq.id) {
      setDocTarget(null);
      return;
    }
    setDocTarget(eq);
    setDocError("");
    setDocSuccess("");
    setDocFile(null);
    const res = await fetch(`/api/equipment/${eq.id}/documents`);
    const data = await res.json().catch(() => []);
    setDocs(Array.isArray(data) ? data : []);
  };

  const chooseFile = (file: File | null) => {
    setDocError("");
    setDocSuccess("");
    if (!file) {
      setDocFile(null);
      return;
    }
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setDocFile(null);
      setDocError("Only PDF files are accepted.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setDocFile(null);
      setDocError("File must be 10 MB or smaller.");
      return;
    }
    setDocFile(file);
    setDocName(file.name.replace(/\.pdf$/i, ""));
  };

  const uploadDoc = async () => {
    if (!docTarget || !docFile || !docName.trim()) {
      setDocError("Name and PDF are required.");
      return;
    }
    setDocBusy(true);
    setDocError("");
    const header = new TextDecoder().decode(new Uint8Array(await docFile.slice(0, 5).arrayBuffer()));
    if (header !== "%PDF-") {
      setDocBusy(false);
      setDocError("Only PDF files are accepted.");
      return;
    }
    const res = await fetch(`/api/equipment/${docTarget.id}/documents`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: docName.trim(),
        category: docCategory,
        fileName: docFile.name,
        size: docFile.size,
      }),
    });
    const text = await res.text();
    let data: any = {};
    try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 200) }; }
    if (!res.ok || !data.uploadUrl) {
      setDocBusy(false);
      setDocError(data.error || `Upload failed (${res.status})`);
      return;
    }
    const put = await fetch(data.uploadUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${data.token}`,
        "Content-Type": "application/pdf",
        "x-upsert": "true",
      },
      body: docFile,
    });
    if (!put.ok) {
      await fetch(`/api/equipment/${docTarget.id}/documents/${data.id}`, { method: "DELETE" }).catch(() => null);
      const detail = await put.text().catch(() => "");
      setDocBusy(false);
      setDocError(detail.slice(0, 180) || "Could not store the PDF.");
      return;
    }
    setDocBusy(false);
    if (!res.ok) {
      setDocError(data.error || `Upload failed (${res.status})`);
      return;
    }
    setDocName("");
    setDocFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    await openDocs(docTarget);
    setDocSuccess("Document uploaded");
  };

  const removeDoc = async () => {
    if (!docTarget || !docToDelete) return;
    setDeletingDoc(true);
    const res = await fetch(`/api/equipment/${docTarget.id}/documents/${docToDelete.id}`, { method: "DELETE" });
    setDeletingDoc(false);
    if (res.ok) {
      setDocToDelete(null);
      openDocs(docTarget);
    } else {
      const data = await res.json().catch(() => ({}));
      setDocError(data.error || "Could not delete document.");
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/equipment/${toDelete.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.error || "Could not delete this equipment.");
        return;
      }
      setToDelete(null);
      setToast("Equipment deleted");
      setTimeout(() => setToast(""), 2500);
      load();
    } catch {
      setDeleteError("Network error. Please try again.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Equipment"
        description="Your machines, their rates, hour meters and service status."
        actions={
          <button
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> Add equipment
          </button>
        }
      />

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, unit, location…"
          className="w-full rounded-lg border border-border bg-card pl-9 pr-3 py-2 text-sm"
        />
      </div>

      {toast && <Notice message={toast} tone={toneOf(toast)} onClose={() => setToast("")} />}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        {loading ? (
          <LoadingRows />
        ) : loadError ? (
          <ErrorState message="We couldn't load your equipment." onRetry={load} />
        ) : filtered.length === 0 ? (
          items.length === 0 ? (
            <EmptyState
              icon={Truck}
              title="Add your first machine"
              description="Enter each machine with its hourly rate. Jobs, quotes, invoices and the AI assistant all use these rates."
              action="Add equipment"
              onAction={() => setModalOpen(true)}
            />
          ) : (
            <div className="p-8 text-center text-sm text-muted-foreground">No equipment matches your search.</div>
          )
        ) : (
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Unit #</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Hour Meter</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Rates</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((eq) => (
                <Fragment key={eq.id}>
                <tr
                  className="cursor-pointer hover:bg-foreground/5"
                  onClick={() => { window.location.href = `/equipment/${eq.id}`; }}
                >
                  <td className="px-4 py-3 font-medium">
                    <Link href={`/equipment/${eq.id}`} className="flex items-center gap-2 hover:text-accent">
                      {eq.photoSource === "upload" ? (
                        <img src={`/api/equipment/${eq.id}/photo`} alt="" className="h-8 w-10 rounded object-cover" />
                      ) : eq.photoUrl ? (
                        <img src={eq.photoUrl} alt="" className="h-8 w-10 rounded object-cover" />
                      ) : null}
                      <span>
                        {eq.name}
                        {eq.photoSource === "unsplash" && eq.photoPhotographer && (
                          <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground">
                            Photo by <a href={eq.photoPhotographerUrl || eq.photoSourceUrl || "#"} target="_blank" className="underline" onClick={(e) => e.stopPropagation()}>{eq.photoPhotographer}</a> on <a href="https://unsplash.com/?utm_source=equipmentai&utm_medium=referral" target="_blank" className="underline" onClick={(e) => e.stopPropagation()}>Unsplash</a>
                          </span>
                        )}
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{eq.unitNumber}</td>
                  <td className="px-4 py-3">{eq.category}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${statusStyles[eq.status] || ""}`}>
                      {eq.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${serviceStyles[eq.serviceStatus || "Not configured"] || ""}`}>
                      {eq.serviceStatus || "Not configured"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{eq.hourMeter != null ? eq.hourMeter.toLocaleString() : "—"}</td>
                  <td className="px-4 py-3">{eq.location || "—"}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    ${eq.hourlyRate}/hr · ${eq.dailyRate}/day
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={(e) => { e.stopPropagation(); openDocs(eq); }}
                        className={`rounded-lg border px-3 py-1.5 text-xs ${docTarget?.id === eq.id ? "border-accent bg-accent/10 text-accent" : "border-accent/40 text-accent hover:bg-accent/10"}`}
                      >
                        {docTarget?.id === eq.id ? "Hide documents" : "Documents"}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing(eq);
                          setModalOpen(true);
                        }}
                        className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-foreground/5"
                        aria-label={`Edit ${eq.name}`}
                      >
                        <Pencil className="mr-1 inline h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteError(null);
                          setToDelete(eq);
                        }}
                        className="text-muted-foreground hover:text-danger"
                        aria-label={`Delete ${eq.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
                {docTarget?.id === eq.id && (
                  <tr>
                    <td colSpan={9} className="bg-background/40 px-4 py-3">
                      <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
                        <div className="text-sm font-medium">Documents · {eq.name}</div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => chooseFile(e.target.files?.[0] || null)}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="rounded-lg border border-accent/40 px-3 py-2 text-sm text-accent hover:bg-accent/10"
                        >
                          Upload Document
                        </button>
                        {docFile && (
                          <div className="space-y-2 rounded border border-border p-3">
                            <div className="text-sm">{docFile.name}</div>
                            <div className="text-xs text-muted-foreground">{(docFile.size / 1024).toFixed(0)} KB · PDF</div>
                            <input value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="Document name" className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
                            <select value={docCategory} onChange={(e) => setDocCategory(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
                              {["Insurance", "Pre-trip inspection", "Inspection report", "Maintenance record", "Ownership", "Safety certificate", "Operator manual", "Other"].map((c) => <option key={c}>{c}</option>)}
                            </select>
                            <button onClick={uploadDoc} disabled={docBusy} className="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground disabled:opacity-50">
                              {docBusy ? "Uploading…" : "Confirm upload"}
                            </button>
                          </div>
                        )}
                        {docError && <p className="text-sm text-red-400">{docError}</p>}
                        {docSuccess && <p className="text-sm text-emerald-400">{docSuccess}</p>}
                        {docs.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No documents yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {docs.map((doc) => (
                              <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-3 py-2 text-sm">
                                <div>
                                  <div>{doc.name} · PDF</div>
                                  <div className="text-xs text-muted-foreground">{doc.category} · {new Date(doc.createdAt).toLocaleDateString()} · {(doc.size / 1024).toFixed(0)} KB</div>
                                </div>
                                <div className="flex gap-2">
                                  <button onClick={() => setViewingDoc({ id: doc.id, name: doc.name, equipmentId: eq.id })} className="text-xs text-accent">View</button>
                                  <button onClick={() => setDocToDelete(doc)} className="text-xs text-muted-foreground hover:text-danger">Delete</button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {viewingDoc && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0f19]">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <button onClick={() => setViewingDoc(null)} className="rounded-lg border border-border px-3 py-2 text-sm">← Back to Equipment</button>
            <div className="truncate text-sm font-medium">{viewingDoc.name}</div>
            <a href={`/api/equipment/${viewingDoc.equipmentId}/documents/${viewingDoc.id}`} target="_blank" className="rounded-lg border border-border px-3 py-2 text-sm">Open in new tab</a>
          </div>
          <iframe src={`/api/equipment/${viewingDoc.equipmentId}/documents/${viewingDoc.id}`} title={viewingDoc.name} className="h-full w-full flex-1 bg-white" />
        </div>
      )}

      <Modal open={modalOpen} onClose={() => { setModalOpen(false); setEditing(null); }} title={editing ? "Edit Equipment" : "Add Equipment"}>
        <EquipmentForm
          initial={editing ? {
            ...editing,
            year: editing.year?.toString() || "",
            hourlyRate: editing.hourlyRate?.toString() || "",
            dailyRate: editing.dailyRate?.toString() || "",
            hourMeter: editing.hourMeter?.toString() || "",
            latitude: editing.latitude?.toString() || "",
            longitude: editing.longitude?.toString() || "",
            attachments: (editing.attachments || []).map((a: any) => ({
              name: a.name,
              manufacturer: a.manufacturer || "",
              model: a.model || "",
              serialNumber: a.serialNumber || "",
              billingMethod: a.billingMethod || "hourly",
              rate: a.rate?.toString() || "0",
              notes: a.notes || "",
            })),
          } : undefined}
          equipmentId={editing?.id}
          onSave={handleSave}
          onCancel={() => { setModalOpen(false); setEditing(null); }}
        />
      </Modal>

      <ConfirmDialog
        open={!!docToDelete}
        onClose={() => { if (!deletingDoc) setDocToDelete(null); }}
        onConfirm={removeDoc}
        title="Delete document?"
        description={docToDelete ? `Delete “${docToDelete.name}”? This cannot be undone.` : ""}
        confirmLabel="Delete Document"
        loading={deletingDoc}
      />
      <ConfirmDialog
        open={!!toDelete}
        onClose={() => {
          if (!deleting) setToDelete(null);
        }}
        onConfirm={confirmDelete}
        title="Delete equipment?"
        description={
          toDelete
            ? `Permanently delete “${toDelete.name}” (${toDelete.unitNumber})? This cannot be undone. Any quote or job links will be cleared.`
            : ""
        }
        confirmLabel="Delete Equipment"
        loading={deleting}
        error={deleteError}
      />
    </div>
  );
}
