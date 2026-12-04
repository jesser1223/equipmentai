"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, CalendarClock, Search, Settings2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, LoadingRows, Notice, PageHeader } from "@/components/ui/page";

type Plan = {
  planLabel: string;
  hasAccess: boolean;
  accessNote: string;
  endsAt: string | null;
  daysLeft: number | null;
  renews: boolean;
  editable: boolean;
};

type Org = {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  subscriptionStatus: string | null;
  trialStart: string | null;
  users: { name: string; email: string }[];
  _count: { equipment: number; users: number };
  auditLogs: { action: string; reason: string | null; createdAt: string }[];
  plan: Plan;
};

type Counts = { pending: number; approved: number; denied: number; suspended: number; trialing: number; paying: number; total: number };

const APPROVAL_TONE: Record<string, string> = {
  Approved: "bg-success/15 text-success",
  Pending: "bg-warning/15 text-warning",
  Denied: "bg-danger/15 text-danger",
  Suspended: "bg-foreground/10 text-muted",
};

function longDate(d: string | null) {
  return d ? new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "—";
}

/** YYYY-MM-DD in the viewer's own time zone, for the date picker. */
function localDay(d: string) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

function TimeLeft({ plan }: { plan: Plan }) {
  if (plan.daysLeft == null) return <span className="text-muted-foreground">—</span>;
  const tone = !plan.hasAccess || plan.daysLeft === 0 ? "text-danger" : plan.daysLeft <= 7 ? "text-warning" : "text-foreground";
  return (
    <div>
      <div className={`font-medium ${tone}`}>
        {!plan.hasAccess ? "Ended" : plan.renews ? "Renews" : `${plan.daysLeft} day${plan.daysLeft === 1 ? "" : "s"} left`}
      </div>
      <div className="text-xs text-muted-foreground">{plan.renews ? "on " : plan.hasAccess ? "until " : ""}{longDate(plan.endsAt)}</div>
    </div>
  );
}

export default function AdminPage() {
  const [data, setData] = useState<{ organizations: Org[]; counts: Counts } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const load = async () => {
    setLoadError("");
    try {
      const res = await fetch("/api/admin/organizations");
      if (res.status === 403) throw new Error("Only the platform owner can open this page.");
      if (!res.ok) throw new Error("We couldn't load the company list.");
      setData(await res.json());
    } catch (e: any) {
      setLoadError(e.message || "We couldn't load the company list.");
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const orgs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.organizations || []).filter((o) => {
      if (filter === "trial" && !(o.subscriptionStatus === "trialing" && o.plan.hasAccess)) return false;
      if (filter === "ending" && !(o.plan.hasAccess && o.plan.daysLeft != null && o.plan.daysLeft <= 7 && !o.plan.renews)) return false;
      if (filter === "ended" && o.plan.hasAccess) return false;
      if (filter === "paying" && o.subscriptionStatus !== "active") return false;
      if (["pending", "approved", "denied", "suspended"].includes(filter) && o.status.toLowerCase() !== filter) return false;
      if (q && !o.name.toLowerCase().includes(q) && !o.users[0]?.email?.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, filter, query]);

  const selected = data?.organizations.find((o) => o.id === selectedId) || null;

  return (
    <div className="space-y-6">
      <PageHeader title="Companies" description="Every company using EquipmentAI: approval, plan and how long each one has left." />
      {notice && <Notice message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} />}

      {data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Waiting for approval" value={data.counts.pending} onClick={() => setFilter("pending")} highlight={data.counts.pending > 0} />
          <Tile label="On free trial" value={data.counts.trialing} onClick={() => setFilter("trial")} />
          <Tile label="Paying" value={data.counts.paying} onClick={() => setFilter("paying")} />
          <Tile label="All companies" value={data.counts.total} onClick={() => setFilter("all")} />
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search company or email"
            className="w-full rounded-lg border border-border bg-card py-2 pl-9 pr-3 text-sm"
          />
        </label>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <option value="all">All companies</option>
          <option value="pending">Waiting for approval</option>
          <option value="trial">On free trial</option>
          <option value="ending">Ending within 7 days</option>
          <option value="ended">Access ended</option>
          <option value="paying">Paying</option>
          <option value="suspended">Suspended</option>
          <option value="denied">Denied</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {loadError ? (
          <ErrorState message={loadError} onRetry={load} />
        ) : !data ? (
          <LoadingRows rows={5} />
        ) : orgs.length === 0 ? (
          <EmptyState icon={Building2} title="No companies match" description="Try a different search or filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Company</th>
                  <th className="px-4 py-3 font-medium">Account</th>
                  <th className="px-4 py-3 font-medium">Plan</th>
                  <th className="px-4 py-3 font-medium">Time left</th>
                  <th className="px-4 py-3 font-medium">Joined</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {orgs.map((o) => (
                  <tr key={o.id} className="cursor-pointer hover:bg-foreground/5" onClick={() => setSelectedId(o.id)}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{o.name}</div>
                      <div className="text-xs text-muted-foreground">{o.users[0]?.email || "No users"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${APPROVAL_TONE[o.status] || "bg-foreground/10"}`}>{o.status}</span>
                    </td>
                    <td className="px-4 py-3">{o.plan.planLabel}</td>
                    <td className="px-4 py-3"><TimeLeft plan={o.plan} /></td>
                    <td className="px-4 py-3 text-muted-foreground">{longDate(o.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <button className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-foreground/5">
                        <Settings2 className="h-3.5 w-3.5" /> Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <ManageCompany
          org={selected}
          onClose={() => setSelectedId(null)}
          onDone={(message) => {
            setNotice({ message, tone: "success" });
            load();
          }}
        />
      )}
    </div>
  );
}

function Tile({ label, value, onClick, highlight }: { label: string; value: number; onClick: () => void; highlight?: boolean }) {
  return (
    <button onClick={onClick} className={`rounded-xl border bg-card p-4 text-left hover:bg-foreground/5 ${highlight ? "border-warning/50" : "border-border"}`}>
      <div className="text-2xl font-bold">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </button>
  );
}

function ManageCompany({ org, onClose, onDone }: { org: Org; onClose: () => void; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [days, setDays] = useState("30");
  const [date, setDate] = useState(org.plan.endsAt ? localDay(org.plan.endsAt) : "");
  const [confirm, setConfirm] = useState<null | "end" | "suspend" | "deny">(null);

  const send = async (payload: Record<string, unknown>, message: string) => {
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/organizations/${org.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "That didn't save. Please try again.");
      onDone(message);
      // Let the header refresh its "days left" chip straight away.
      window.dispatchEvent(new Event("billing-changed"));
      onClose();
    } catch (e: any) {
      setError(e.message || "That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const addDays = (n: number) => send({ action: "add_days", days: n }, `${org.name}: ${n > 0 ? "added" : "removed"} ${Math.abs(n)} day${Math.abs(n) === 1 ? "" : "s"}.`);

  return (
    <Modal open onClose={() => !busy && onClose()} title={org.name}>
      <div className="space-y-6 text-sm">
        {error && <Notice message={error} tone="error" onClose={() => setError("")} />}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Info label="Owner" value={org.users[0]?.name || "—"} />
          <Info label="Email" value={org.users[0]?.email || "—"} />
          <Info label="Account" value={org.status} />
          <Info label="Plan" value={org.plan.planLabel} />
          <Info label="Access" value={org.plan.hasAccess ? "Full access" : "Ended"} />
          <Info label="Machines / users" value={`${org._count.equipment} / ${org._count.users}`} />
        </dl>

        <section className="rounded-lg border border-border p-4">
          <h3 className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4" /> Time left</h3>
          <p className="mt-1 text-muted-foreground">
            {org.plan.daysLeft == null
              ? "No end date set."
              : org.plan.renews
                ? `Renews automatically on ${longDate(org.plan.endsAt)}.`
                : org.plan.hasAccess
                  ? `${org.plan.daysLeft} day${org.plan.daysLeft === 1 ? "" : "s"} left, until ${longDate(org.plan.endsAt)}.`
                  : `Ended ${longDate(org.plan.endsAt)}.`}
          </p>

          {!org.plan.editable ? (
            <p className="mt-3 rounded-lg bg-foreground/5 p-3 text-muted-foreground">
              This company pays through Stripe, so Stripe sets its dates. To give them free time or change a date, use your Stripe dashboard.
            </p>
          ) : org.status !== "Approved" ? (
            <p className="mt-3 rounded-lg bg-foreground/5 p-3 text-muted-foreground">Approve or restore the company first. Time only counts once they can sign in.</p>
          ) : (
            <div className="mt-4 space-y-4">
              <div>
                <div className="mb-2 text-xs font-medium text-muted-foreground">Add free time</div>
                <div className="flex flex-wrap gap-2">
                  {[7, 14, 30, 90].map((n) => (
                    <button key={n} disabled={busy} onClick={() => addDays(n)} className="rounded-lg border border-border px-3 py-1.5 font-medium hover:bg-foreground/5 disabled:opacity-50">
                      +{n} days
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = Math.round(Number(days));
                    if (!n) return setError("Enter a number of days, for example 10, or -5 to take days away.");
                    addDays(n);
                  }}
                >
                  <label className="text-xs font-medium text-muted-foreground">Add or remove days</label>
                  <div className="mt-1 flex gap-2">
                    <input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" className="w-24 rounded-lg border border-border bg-background px-3 py-2" />
                    <button disabled={busy} className="rounded-lg bg-accent px-3 py-2 font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50">Apply</button>
                  </div>
                  <span className="mt-1 block text-[11px] text-muted-foreground">Use a minus sign to take days away.</span>
                </form>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!date) return setError("Pick an end date.");
                    send({ action: "set_end", date }, `${org.name}: access now runs until ${longDate(`${date}T12:00:00`)}.`);
                  }}
                >
                  <label className="text-xs font-medium text-muted-foreground">Or set the exact end date</label>
                  <div className="mt-1 flex gap-2">
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-border bg-background px-3 py-2" />
                    <button disabled={busy} className="rounded-lg bg-accent px-3 py-2 font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50">Save</button>
                  </div>
                  <span className="mt-1 block text-[11px] text-muted-foreground">Access lasts to the end of that day.</span>
                </form>
              </div>

              {org.plan.hasAccess && (
                <div className="border-t border-border pt-4">
                  <button onClick={() => setConfirm("end")} className="text-danger hover:underline">End access now</button>
                </div>
              )}
            </div>
          )}
        </section>

        <section>
          <h3 className="font-semibold">Account</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {org.status !== "Approved" && org.status !== "Suspended" && (
              <ActionButton busy={busy} onClick={() => send({ action: "approve" }, `${org.name} approved.`)} tone="success">Approve</ActionButton>
            )}
            {org.status === "Pending" && (
              <ActionButton busy={busy} onClick={() => setConfirm("deny")} tone="danger">Deny</ActionButton>
            )}
            {org.status === "Approved" && (
              <ActionButton busy={busy} onClick={() => setConfirm("suspend")} tone="danger">Suspend</ActionButton>
            )}
            {org.status === "Suspended" && (
              <ActionButton busy={busy} onClick={() => send({ action: "restore" }, `${org.name} restored.`)} tone="success">Restore</ActionButton>
            )}
          </div>
        </section>

        {confirm && (
          <div className="rounded-lg border border-danger/40 bg-danger/5 p-4">
            <p>
              {confirm === "end" && "End their access now? They keep all their data and can still subscribe."}
              {confirm === "suspend" && "Suspend this company? Nobody there can sign in until you restore it. Their data is kept."}
              {confirm === "deny" && "Deny this sign-up? They won't be able to sign in. You can approve them later."}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                disabled={busy}
                onClick={() =>
                  confirm === "end"
                    ? send({ action: "end_now" }, `${org.name}: access ended.`)
                    : send({ action: confirm }, `${org.name} ${confirm === "suspend" ? "suspended" : "denied"}.`)
                }
                className="rounded-lg bg-danger px-3 py-1.5 font-medium text-white disabled:opacity-50"
              >
                {confirm === "end" ? "Yes, end access" : confirm === "suspend" ? "Yes, suspend" : "Yes, deny"}
              </button>
              <button onClick={() => setConfirm(null)} className="rounded-lg border border-border px-3 py-1.5">Cancel</button>
            </div>
          </div>
        )}

        {org.auditLogs.length > 0 && (
          <section>
            <h3 className="font-semibold">Recent changes</h3>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
              {org.auditLogs.map((l, i) => (
                <li key={i}>
                  {longDate(l.createdAt)}: {l.action}{l.reason ? ` (${l.reason})` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium">{value}</dd>
    </div>
  );
}

function ActionButton({ busy, onClick, tone, children }: { busy: boolean; onClick: () => void; tone: "success" | "danger"; children: React.ReactNode }) {
  const cls = tone === "success" ? "border-success/40 text-success" : "border-danger/40 text-danger";
  return (
    <button disabled={busy} onClick={onClick} className={`rounded-lg border px-3 py-1.5 font-medium hover:bg-foreground/5 disabled:opacity-50 ${cls}`}>
      {children}
    </button>
  );
}
