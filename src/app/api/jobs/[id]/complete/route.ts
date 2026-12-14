import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { validateHourMeterUpdate } from "@/lib/maintenance";
import { meterAdditions } from "@/lib/job-machines";
import { parseDay, requestTimeZone } from "@/lib/dates";
import { jobCrewInclude } from "@/lib/crew";
import { jobDays, saveCrewHours } from "@/lib/crew-db";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const job = await prisma.job.findFirst({
    where: { id, organizationId: orgId },
    include: { equipment: true, invoice: true, machines: { include: { equipment: true } } },
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (job.status === "Completed") {
    return NextResponse.json({ error: "Job is already completed." }, { status: 409 });
  }

  const body = await req.json();
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const actualHours = num(body.actualHours);
  const actualAttachmentHours = num(body.actualAttachmentHours);
  const drivingHours = num(body.drivingHours);
  const fuelLiters = num(body.fuelLiters);
  const fuelCost = num(body.fuelCost);

  for (const [label, v] of [["Actual hours", actualHours], ["Attachment hours", actualAttachmentHours], ["Driving hours", drivingHours], ["Fuel litres", fuelLiters], ["Fuel cost", fuelCost]] as const) {
    if (v != null && (isNaN(v) || v < 0)) return NextResponse.json({ error: `${label} must be a non-negative number.` }, { status: 400 });
  }

  // Hours for each extra machine on the job: [{ equipmentId, hours }].
  const extraHours: Record<string, number> = {};
  if (Array.isArray(body.machines)) {
    for (const m of body.machines) {
      const h = Number(m?.hours);
      if (!job.machines.some((x) => x.equipmentId === m?.equipmentId)) continue;
      if (isNaN(h) || h < 0) return NextResponse.json({ error: "Machine hours must be a non-negative number." }, { status: 400 });
      extraHours[m.equipmentId] = h;
    }
  }

  const attachments: { id: string; name: string; rate: number; hours: number }[] = Array.isArray(body.attachments)
    ? body.attachments.map((a: any) => ({ id: String(a.id), name: String(a.name || "Attachment"), rate: Number(a.rate) || 0, hours: Number(a.hours) || 0 }))
    : [];
  if (attachments.some((a) => a.hours < 0)) return NextResponse.json({ error: "Attachment hours must be a non-negative number." }, { status: 400 });

  // Hour meters: each machine gets its own hours plus attachment hours used on it.
  const owners = Object.fromEntries(
    (await prisma.attachment.findMany({ where: { id: { in: attachments.map((a) => a.id) }, organizationId: orgId }, select: { id: true, equipmentId: true } })).map((a) => [a.id, a.equipmentId]),
  );
  const machineHours = [
    ...(job.equipmentId ? [{ equipmentId: job.equipmentId, hours: actualHours || 0 }] : []),
    ...job.machines.filter((m) => m.equipmentId !== job.equipmentId).map((m) => ({ equipmentId: m.equipmentId, hours: extraHours[m.equipmentId] || 0 })),
  ];
  const additions = meterAdditions(machineHours, attachments, owners);
  const meters = await prisma.equipment.findMany({ where: { id: { in: Object.keys(additions) }, organizationId: orgId }, select: { id: true, hourMeter: true } });
  const updates: { id: string; hourMeter: number }[] = [];
  for (const m of meters) {
    const next = (m.hourMeter ?? 0) + additions[m.id];
    const check = validateHourMeterUpdate(m.hourMeter, next);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
    updates.push({ id: m.id, hourMeter: next });
  }

  const completedAt = body.completedAt ? new Date(body.completedAt) : new Date();
  const endDate = parseDay(body.endDate, requestTimeZone(req), job.endDate) ?? job.endDate;

  let crewError: string | null = null;
  const updated = await prisma.$transaction(async (tx) => {
    // Each crew member's hours: [{ employeeId, hours, included }].
    crewError = await saveCrewHours(tx, id, body.crew, jobDays(job.startDate, endDate));
    if (crewError) throw new Error("crew");
    const j = await tx.job.update({
      where: { id },
      data: {
        status: "Completed",
        completedAt,
        endDate,
        actualHours,
        actualAttachmentHours: actualAttachmentHours ?? (attachments.reduce((s, a) => s + a.hours, 0) || null),
        drivingHours,
        fuelLiters,
        fuelCost,
        completionNotes: body.completionNotes || null,
        attachmentUsage: attachments.length ? attachments : body.attachments === undefined ? (job.attachmentUsage ?? undefined) : [],
      },
      include: { customer: true, equipment: true, invoice: true, machines: { include: { equipment: true } }, ...jobCrewInclude },
    });
    for (const [equipmentId, hours] of Object.entries(extraHours)) {
      await tx.jobMachine.update({ where: { jobId_equipmentId: { jobId: id, equipmentId } }, data: { hours } });
    }
    for (const u of updates) await tx.equipment.update({ where: { id: u.id }, data: { hourMeter: u.hourMeter } });
    return j;
  }).catch((e) => { if (crewError) return null; throw e; });
  if (!updated) return NextResponse.json({ error: crewError }, { status: 400 });

  return NextResponse.json(updated);
}
