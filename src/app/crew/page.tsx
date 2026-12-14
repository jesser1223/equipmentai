"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { CalendarDays, Check, Clock, LogOut, MapPin, Navigation, Phone, StickyNote, Truck, Users } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";

type CrewJob = {
  id: string; title: string; status: string; startDate: string | null; endDate: string | null; location: string | null; notes: string | null;
  customer: { name: string; phone: string | null }; machines: string[]; crewmates: string[];
  myHours: number | null; myNote: string | null; loggedAt: string | null; canLog: boolean;
};
type Data = { me: { name: string; title: string | null; company: string; companyPhone: string | null }; jobs: CrewJob[] };

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) : "No date yet");
const fmtTime = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.getHours() || d.getMinutes() ? d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }) : "";
};

/** Which group a job belongs in, by the crew member's own clock. */
function groupOf(j: CrewJob, now: Date) {
  if (j.status === "Completed") return "done";
  const start = j.startDate ? new Date(j.startDate) : null;
  const end = j.endDate ? new Date(j.endDate) : start;
  const today = dayKey(now);
  if (j.status === "In Progress") return "today";
  if (start && end && dayKey(start) <= today && today <= dayKey(end)) return "today";
  if (start && dayKey(start) === today) return "today";
  if (start && start < now && (!end || end < now)) return "today"; // overdue: still needs doing
  return "upcoming";
}

export default function CrewPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  // Light, like the company app, unless the person picked dark.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", localStorage.getItem("app-theme") === "dark");
  }, []);

  const load = useCallback(async () => {
    const res = await fetch("/api/crew/jobs", { cache: "no-store" });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setError(d.error || "Couldn't load your jobs. Pull down to try again.");
    setError("");
    setData(d);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const now = new Date();
  const groups = { today: [] as CrewJob[], upcoming: [] as CrewJob[], done: [] as CrewJob[] };
  for (const j of data?.jobs || []) groups[groupOf(j, now)].push(j);
  groups.done.reverse();

  return (
    <div className="app-shell min-h-screen bg-background text-foreground">
      <header className="app-sidebar sticky top-0 z-10 flex items-center justify-between gap-3 bg-sidebar px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark size={30} />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-semibold">{data?.me.company || "EquipmentAI"}</div>
            <div className="truncate text-[11px] text-white/60">{data ? `${data.me.name}${data.me.title ? ` · ${data.me.title}` : ""}` : "Crew app"}</div>
          </div>
        </div>
        <button onClick={() => signOut({ callbackUrl: "/login" })} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-white/70 hover:bg-white/10 hover:text-white">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </header>

      <main className="mx-auto max-w-xl space-y-6 px-4 pb-16 pt-5">
        {error && <div role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</div>}
        {!data && !error && <p className="py-10 text-center text-sm text-muted-foreground">Loading your jobs…</p>}

        {data && (
          <>
            <Section title="Today" empty="Nothing on for today." jobs={groups.today} onSaved={load} highlight />
            <Section title="Coming up" empty="No upcoming jobs yet." jobs={groups.upcoming} onSaved={load} />
            {groups.done.length > 0 && <Section title="Finished (last 2 weeks)" jobs={groups.done} onSaved={load} />}
            {data.me.companyPhone && (
              <a href={`tel:${data.me.companyPhone}`} className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-3 text-sm font-medium">
                <Phone className="h-4 w-4" /> Call the office
              </a>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Section({ title, jobs, empty, onSaved, highlight }: { title: string; jobs: CrewJob[]; empty?: string; onSaved: () => void; highlight?: boolean }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        {title} <span className="rounded-full bg-foreground/[0.07] px-2 text-xs text-muted">{jobs.length}</span>
      </h2>
      {jobs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="space-y-3">{jobs.map((j) => <JobCard key={j.id} job={j} onSaved={onSaved} highlight={highlight} />)}</div>
      )}
    </section>
  );
}

function JobCard({ job, onSaved, highlight }: { job: CrewJob; onSaved: () => void; highlight?: boolean }) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(job.myHours != null ? String(job.myHours) : "");
  const [note, setNote] = useState(job.myNote || "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/api/crew/jobs/${job.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hours, note }) });
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg({ text: d.error || "Couldn't save. Try again.", ok: false });
    setMsg({ text: "Saved. The office will see your hours.", ok: true });
    setOpen(false);
    onSaved();
  };

  const days = job.startDate && job.endDate && new Date(job.endDate).toDateString() !== new Date(job.startDate).toDateString()
    ? `${fmtDay(job.startDate)} – ${fmtDay(job.endDate)}` : fmtDay(job.startDate);
  const time = fmtTime(job.startDate);
  const maps = job.location ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(job.location)}` : null;

  return (
    <article className={`overflow-hidden rounded-xl border bg-card ${highlight ? "border-accent/50" : "border-border"}`}>
      <div className="space-y-2.5 p-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <CalendarDays className="h-3.5 w-3.5" /> {days}{time ? ` · ${time}` : ""}
            {job.status === "In Progress" && <span className="rounded-full bg-accent/15 px-1.5 text-[10px] font-semibold">In progress</span>}
          </div>
          <h3 className="mt-1 text-base font-semibold">{job.title}</h3>
          <div className="text-sm text-muted">{job.customer.name}</div>
        </div>
        {job.location && <Row icon={MapPin}>{job.location}</Row>}
        {job.machines.length > 0 && <Row icon={Truck}>{job.machines.join(", ")}</Row>}
        {job.crewmates.length > 0 && <Row icon={Users}>With {job.crewmates.join(", ")}</Row>}
        {job.notes && <Row icon={StickyNote}><span className="whitespace-pre-line">{job.notes}</span></Row>}
        <Row icon={Clock}>
          {job.myHours != null ? <span><strong>{job.myHours} h</strong> logged{job.myNote ? ` · “${job.myNote}”` : ""}</span> : <span className="text-muted-foreground">No hours logged yet</span>}
        </Row>
        {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
      </div>

      {open ? (
        <div className="space-y-3 border-t border-border bg-foreground/[0.02] p-4">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Hours you worked{job.endDate && job.startDate && job.endDate !== job.startDate ? " (whole job)" : ""}</span>
            <input type="number" inputMode="decimal" min="0" step="0.25" value={hours} onChange={(e) => setHours(e.target.value)} autoFocus className="w-full rounded-lg border border-border bg-background px-3 py-3 text-lg" placeholder="e.g. 8" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Note for the office (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm" placeholder="e.g. 1 h waiting on the dump truck" />
          </label>
          <div className="flex gap-2">
            <button onClick={() => setOpen(false)} className="flex-1 rounded-lg border border-border py-3 text-sm font-medium">Cancel</button>
            <button onClick={save} disabled={saving} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent py-3 text-sm font-semibold text-accent-foreground disabled:opacity-50">
              <Check className="h-4 w-4" /> {saving ? "Saving…" : "Save hours"}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 border-t border-border text-sm font-medium">
          {maps ? <a href={maps} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 py-3 hover:bg-foreground/5"><Navigation className="h-4 w-4" /> Directions</a> : <span className="flex items-center justify-center py-3 text-muted-foreground">No address</span>}
          {job.customer.phone ? <a href={`tel:${job.customer.phone}`} className="flex items-center justify-center gap-1.5 border-l border-border py-3 hover:bg-foreground/5"><Phone className="h-4 w-4" /> Call</a> : <span className="flex items-center justify-center border-l border-border py-3 text-muted-foreground">No phone</span>}
          {job.canLog ? (
            <button onClick={() => setOpen(true)} className="flex items-center justify-center gap-1.5 border-l border-border bg-accent/10 py-3 font-semibold text-accent hover:bg-accent/20"><Clock className="h-4 w-4" /> {job.myHours != null ? "Edit hours" : "Log hours"}</button>
          ) : (
            <span className="flex items-center justify-center gap-1 border-l border-border py-3 text-xs text-muted-foreground"><Check className="h-3.5 w-3.5" /> Finished</span>
          )}
        </div>
      )}
    </article>
  );
}

function Row({ icon: Icon, children }: { icon: typeof MapPin; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
