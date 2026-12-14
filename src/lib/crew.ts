/**
 * Crew on jobs: who's billed as labour, what the labour cost the company, and the job's profit.
 * Pure rules, used by the finish dialog, invoice drafts and the assistant (tested in crew.check.ts).
 */

export type CrewMember = {
  employeeId: string;
  name: string;
  title?: string | null;
  /** Billed to the customer per hour. */
  chargeRate: number;
  /** Paid to the employee per hour. */
  wage: number;
  /** Already covered by the machine rate: not billed as labour. */
  included: boolean;
  hours?: number | null;
};

export type LabourCharge = { name: string; title?: string | null; rate: number; hours: number };

const round = (n: number) => Math.round(n * 100) / 100;

/** Billed labour for the invoice, plus anything that stops a line being billed. */
export function labourCharges(crew: CrewMember[]) {
  const labour: LabourCharge[] = [];
  const missing: string[] = [];
  for (const c of crew) {
    if (c.included) continue;
    const hours = c.hours ?? 0;
    if (!(hours > 0)) {
      missing.push(`${c.name}'s hours`);
      continue;
    }
    if (!(c.chargeRate > 0)) {
      missing.push(`${c.name}'s charge rate`);
      continue;
    }
    labour.push({ name: c.name, title: c.title, rate: c.chargeRate, hours });
  }
  return { labour, missing };
}

/** What the crew cost the company in wages (everyone, billed or not). */
export function labourCost(crew: CrewMember[]) {
  return round(crew.reduce((s, c) => s + (c.hours ?? 0) * (c.wage || 0), 0));
}

/** Profit before tax: what's billed (without tax) minus wages and fuel. Null when nothing's billed yet. */
export function jobProfit(subtotal: number, crew: CrewMember[], fuelCost?: number | null) {
  if (!(subtotal > 0)) return null;
  return round(subtotal - labourCost(crew) - (fuelCost || 0));
}

/** JobCrew rows (with employee) from the database into CrewMember. */
export function crewOf(job: { crew?: { employeeId: string; chargeRate: number; wage: number; included: boolean; hours: number | null; employee: { name: string; title: string | null } }[] }): CrewMember[] {
  return (job.crew || []).map((c) => ({
    employeeId: c.employeeId, name: c.employee.name, title: c.employee.title,
    chargeRate: c.chargeRate, wage: c.wage, included: c.included, hours: c.hours,
  }));
}

/** Prisma include for a job's crew, oldest first. */
export const jobCrewInclude = { crew: { include: { employee: { select: { name: true, title: true } } }, orderBy: { createdAt: "asc" as const } } };

/** Reads the crew list sent by the job form: [{ employeeId, included }]. Unknown or repeated people are dropped. */
export function readCrewInput(value: unknown, known: Set<string>) {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const out: { employeeId: string; included: boolean }[] = [];
  for (const v of value) {
    const id = String((v as any)?.employeeId || "");
    if (!known.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ employeeId: id, included: !!(v as any)?.included });
  }
  return out;
}

/** Hours typed for a crew member: blank is "not entered", anything else must be 0–24 per day worked. */
export function readHours(v: unknown, days = 1): { ok: true; hours: number | null } | { ok: false; error: string } {
  if (v === null || v === undefined || v === "") return { ok: true, hours: null };
  const n = Number(v);
  if (isNaN(n) || n < 0) return { ok: false, error: "Hours must be a number of 0 or more." };
  if (n > 24 * Math.max(1, days)) return { ok: false, error: "That's more hours than the job's days allow." };
  return { ok: true, hours: Math.round(n * 100) / 100 };
}
