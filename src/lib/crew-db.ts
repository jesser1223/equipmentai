import type { Prisma } from "@prisma/client";
import { readCrewInput, readHours } from "@/lib/crew";

/**
 * Saves a job's crew from the job form ([{ employeeId, included }]). People already on the job keep the rates
 * agreed when they were added and their hours; new people get their current rates. Leaves the crew alone
 * when the form didn't send one. Returns an error message, or null.
 */
export async function saveJobCrew(tx: Prisma.TransactionClient, orgId: string, jobId: string, raw: unknown): Promise<string | null> {
  if (raw === undefined) return null;
  const existing = await tx.jobCrew.findMany({ where: { jobId } });
  const wanted = Array.isArray(raw) ? raw.map((v: any) => String(v?.employeeId || "")) : [];
  // Active employees can be added; anyone already on the job can stay even if they've since been made inactive.
  const employees = await tx.employee.findMany({
    where: { organizationId: orgId, id: { in: wanted }, OR: [{ active: true }, { id: { in: existing.map((c) => c.employeeId) } }] },
  });
  const crew = readCrewInput(raw, new Set(employees.map((e) => e.id)));
  if (crew === null) return null;
  if (crew.length !== new Set(wanted.filter(Boolean)).size) return "Someone on the crew isn't an active employee any more. Refresh and try again.";

  await tx.jobCrew.deleteMany({ where: { jobId, employeeId: { notIn: crew.map((c) => c.employeeId) } } });
  for (const c of crew) {
    const e = employees.find((x) => x.id === c.employeeId)!;
    await tx.jobCrew.upsert({
      where: { jobId_employeeId: { jobId, employeeId: c.employeeId } },
      create: { jobId, employeeId: c.employeeId, chargeRate: e.chargeRate, wage: e.wage, included: c.included },
      update: { included: c.included },
    });
  }
  return null;
}

/** Hours (and the included choice) for crew already on a job: [{ employeeId, hours, included? }]. */
export async function saveCrewHours(tx: Prisma.TransactionClient, jobId: string, raw: unknown, days = 1): Promise<string | null> {
  if (!Array.isArray(raw)) return null;
  const onJob = new Set((await tx.jobCrew.findMany({ where: { jobId }, select: { employeeId: true } })).map((c) => c.employeeId));
  for (const v of raw) {
    const employeeId = String((v as any)?.employeeId || "");
    if (!onJob.has(employeeId)) continue;
    const h = readHours((v as any)?.hours, days);
    if (!h.ok) return h.error;
    await tx.jobCrew.update({
      where: { jobId_employeeId: { jobId, employeeId } },
      data: { hours: h.hours, ...(typeof (v as any)?.included === "boolean" ? { included: (v as any).included } : {}) },
    });
  }
  return null;
}

/** Whole days a job spans (at least 1), so hours per person can be sanity-checked. */
export function jobDays(start?: Date | null, end?: Date | null) {
  if (!start || !end) return 1;
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
}
