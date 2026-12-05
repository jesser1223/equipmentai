import type { PrismaClient, Prisma } from "@prisma/client";

/** Include this on job queries to get every machine on the job. */
export const jobMachinesInclude = {
  equipment: true,
  machines: { include: { equipment: true }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.JobInclude;

export type MachineUse = {
  equipmentId: string;
  name: string;
  unitNumber: string | null;
  /** Hourly rate agreed for this job (locked at booking or from the quote). */
  rate: number | null;
  hours: number | null;
  hourMeter: number | null;
  primary: boolean;
};

type JobLike = {
  equipmentId: string | null;
  quotedEquipmentRate: number | null;
  actualHours: number | null;
  equipment?: { id: string; name: string; unitNumber: string | null; hourlyRate: number | null; hourMeter?: number | null } | null;
  machines?: { equipmentId: string; rate: number | null; hours: number | null; equipment?: { name: string; unitNumber: string | null; hourlyRate: number | null; hourMeter?: number | null } | null }[];
};

/** Every machine on a job: the main one first, then the extras, each with its agreed rate and hours. */
export function machinesOf(job: JobLike): MachineUse[] {
  const out: MachineUse[] = [];
  if (job.equipmentId && job.equipment) {
    out.push({
      equipmentId: job.equipmentId,
      name: job.equipment.name,
      unitNumber: job.equipment.unitNumber,
      rate: job.quotedEquipmentRate ?? (job.equipment.hourlyRate || null),
      hours: job.actualHours,
      hourMeter: job.equipment.hourMeter ?? null,
      primary: true,
    });
  }
  for (const m of job.machines || []) {
    if (m.equipmentId === job.equipmentId) continue;
    out.push({
      equipmentId: m.equipmentId,
      name: m.equipment?.name || "Machine",
      unitNumber: m.equipment?.unitNumber ?? null,
      rate: m.rate ?? (m.equipment?.hourlyRate || null),
      hours: m.hours,
      hourMeter: m.equipment?.hourMeter ?? null,
      primary: false,
    });
  }
  return out;
}

/** Extra machines (not the main one) as billing lines for calculateJobCharges. */
export function extraMachineCharges(job: JobLike) {
  return machinesOf(job)
    .filter((m) => !m.primary && (m.hours || 0) > 0)
    .map((m) => ({ name: m.name, unit: m.unitNumber, rate: m.rate || 0, hours: m.hours || 0 }));
}

/** Clean list of machine ids from a request: accepts equipmentIds[] or a single equipmentId. First is the main machine. */
export function requestedMachineIds(body: { equipmentIds?: unknown; equipmentId?: unknown }): string[] {
  const raw = Array.isArray(body.equipmentIds) ? body.equipmentIds : body.equipmentId ? [body.equipmentId] : [];
  const ids: string[] = [];
  for (const v of raw) {
    const id = typeof v === "string" ? v.trim() : "";
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** A booked job that already uses any of these machines in the same time window. */
export function findMachineConflict(
  db: PrismaClient | Prisma.TransactionClient,
  orgId: string,
  equipmentIds: string[],
  start: Date | null,
  end: Date | null,
  excludeJobId?: string,
) {
  if (!equipmentIds.length || !start || !end) return Promise.resolve(null);
  return db.job.findFirst({
    where: {
      organizationId: orgId,
      ...(excludeJobId ? { id: { not: excludeJobId } } : {}),
      status: { notIn: ["Cancelled", "Completed"] },
      startDate: { lt: end },
      endDate: { gt: start },
      OR: [{ equipmentId: { in: equipmentIds } }, { machines: { some: { equipmentId: { in: equipmentIds } } } }],
    },
    select: { id: true, title: true },
  });
}

/** Rate to lock in for a machine on a job: the quoted rate if the job's quote priced that machine, else its saved rate. */
export function rateFor(equipment: { id: string; hourlyRate: number | null }, quoteLines?: { equipmentId: string | null; rate: number; lineType?: string | null }[] | null) {
  const quoted = quoteLines?.find((l) => l.equipmentId === equipment.id && (l.lineType ?? "equipment") === "equipment");
  return quoted ? quoted.rate : equipment.hourlyRate || null;
}

/**
 * Which machine an attachment's hours count toward: its own machine if that machine is on the job,
 * otherwise the job's main machine (it was mounted on something there), otherwise its own machine.
 */
export function attachmentMachine(owner: string | null | undefined, jobMachineIds: string[]): string | null {
  if (owner && jobMachineIds.includes(owner)) return owner;
  if (jobMachineIds.length) return jobMachineIds[0];
  return owner || null;
}

/** Hours to add to each machine's hour meter when a job is finished. */
export function meterAdditions(
  machineHours: { equipmentId: string; hours: number }[],
  attachments: { id: string; hours: number }[],
  attachmentOwners: Record<string, string | null | undefined>,
): Record<string, number> {
  const ids = machineHours.map((m) => m.equipmentId);
  const add: Record<string, number> = {};
  for (const m of machineHours) if (m.hours > 0) add[m.equipmentId] = (add[m.equipmentId] || 0) + m.hours;
  for (const a of attachments) {
    if (!(a.hours > 0)) continue;
    const target = attachmentMachine(attachmentOwners[a.id], ids);
    if (target) add[target] = (add[target] || 0) + a.hours;
  }
  return add;
}
