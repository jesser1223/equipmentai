import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { zonedTime } from "@/lib/assistant-nlu";
import { attachmentMachine } from "@/lib/job-machines";

function validZone(tz: string | null) {
  if (!tz) return "America/Toronto";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return tz;
  } catch {
    return "America/Toronto";
  }
}

/** A "YYYY-MM-DD" day as the instant it starts in the given time zone; offset moves it by whole days. */
function dayStart(value: string, tz: string, offset = 0) {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date(value);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offset));
  return zonedTime({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }, null, tz);
}

type Row = {
  jobIds: Set<string>;
  id: string; name: string; unitNumber: string; type: string; totalHours: number; jobCount: number;
  attachments: Record<string, { id: string; name: string; totalHours: number; jobCount: number }>;
};

export async function GET(req: Request) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const equipmentId = searchParams.get("equipmentId");
  const attachmentId = searchParams.get("attachmentId");
  const search = (searchParams.get("search") || "").trim().toLowerCase();
  const tz = validZone(searchParams.get("tz"));

  // The range runs from the start of "from" to the end of "to", in the user's own time zone.
  const where: any = { organizationId: orgId, status: "Completed" };
  if (from || to) {
    where.completedAt = {};
    if (from) where.completedAt.gte = dayStart(from, tz);
    if (to) where.completedAt.lt = dayStart(to, tz, 1);
  }

  const [jobs, fleet, attachmentList] = await Promise.all([
    prisma.job.findMany({ where, include: { machines: true } }),
    prisma.equipment.findMany({ where: { organizationId: orgId }, select: { id: true, name: true, unitNumber: true, category: true } }),
    prisma.attachment.findMany({ where: { organizationId: orgId }, select: { id: true, equipmentId: true } }),
  ]);
  const machineInfo = Object.fromEntries(fleet.map((m) => [m.id, m]));
  const attachmentOwner: Record<string, string> = Object.fromEntries(attachmentList.map((a) => [a.id, a.equipmentId]));

  const byEquipment: Record<string, Row> = {};
  const row = (id: string): Row | null => {
    const m = machineInfo[id];
    if (!m) return null;
    return (byEquipment[id] ||= { jobIds: new Set(), id, name: m.name, unitNumber: m.unitNumber, type: m.category || "", totalHours: 0, jobCount: 0, attachments: {} });
  };

  for (const job of jobs) {
    const jobMachineIds = [job.equipmentId, ...job.machines.map((m) => m.equipmentId)].filter(Boolean) as string[];
    const touched = new Set<string>();
    const addHours = (id: string | null, hours: number) => {
      if (!id || !(hours > 0)) return null;
      const r = row(id);
      if (!r) return null;
      r.totalHours += hours;
      touched.add(id);
      return r;
    };

    // Machine hours: the main machine plus every extra machine on the job.
    addHours(job.equipmentId, job.actualHours || 0);
    for (const m of job.machines) if (m.equipmentId !== job.equipmentId) addHours(m.equipmentId, m.hours || 0);

    // Attachment hours count toward the machine they were used on.
    if (Array.isArray(job.attachmentUsage)) {
      for (const att of job.attachmentUsage as any[]) {
        const hours = Number(att.hours) || 0;
        if (hours <= 0 || !att.id) continue;
        if (attachmentId && att.id !== attachmentId) continue;
        const r = addHours(attachmentMachine(attachmentOwner[att.id], jobMachineIds), hours);
        if (!r) continue;
        const a = (r.attachments[att.id] ||= { id: att.id, name: att.name || "Attachment", totalHours: 0, jobCount: 0 });
        a.totalHours += hours;
        a.jobCount += 1;
      }
    }
    for (const id of touched) {
      byEquipment[id].jobCount += 1;
      byEquipment[id].jobIds.add(job.id);
    }
  }

  let equipment = Object.values(byEquipment).map(({ jobIds, ...eq }) => ({
    ...eq,
    jobIds: [...jobIds],
    totalHours: Math.round(eq.totalHours * 10) / 10,
    attachments: Object.values(eq.attachments)
      .map((a) => ({ ...a, totalHours: Math.round(a.totalHours * 10) / 10 }))
      .sort((a, b) => b.totalHours - a.totalHours),
  }));

  if (equipmentId) equipment = equipment.filter((eq) => eq.id === equipmentId);
  if (search) {
    equipment = equipment.filter((eq) =>
      eq.name.toLowerCase().includes(search) ||
      eq.unitNumber.toLowerCase().includes(search) ||
      eq.attachments.some((a) => a.name.toLowerCase().includes(search))
    );
  }
  if (attachmentId) {
    equipment = equipment.filter((eq) => eq.attachments.some((a) => a.id === attachmentId));
  }

  equipment.sort((a, b) => b.totalHours - a.totalHours);

  const totalHours = equipment.reduce((s, e) => s + e.totalHours, 0);
  // A job with two machines counts once in the total.
  const totalJobs = new Set(equipment.flatMap((e) => e.jobIds)).size;

  return NextResponse.json({
    from,
    to,
    totalHours: Math.round(totalHours * 10) / 10,
    totalJobs,
    equipmentCount: equipment.length,
    note: "Machine hours include every machine on a job plus attachment hours, counted on the machine the attachment was used on. Attachment hours are also listed under the equipment.",
    equipment: equipment.map(({ jobIds: _ids, ...eq }) => eq),
  });
}
