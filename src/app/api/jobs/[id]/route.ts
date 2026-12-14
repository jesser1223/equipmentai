import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { validateHourMeterUpdate } from "@/lib/maintenance";
import { findMachineConflict, rateFor, requestedMachineIds } from "@/lib/job-machines";
import { parseDay, requestTimeZone } from "@/lib/dates";
import { jobCrewInclude } from "@/lib/crew";
import { jobDays, saveCrewHours, saveJobCrew } from "@/lib/crew-db";

const STATUSES = ["Scheduled", "In Progress", "Completed"];

async function requireJob(id: string): Promise<
  | { error: NextResponse; orgId?: undefined; job?: undefined }
  | { error?: undefined; orgId: string; job: any }
> {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return { error: blocked };
  if (!orgId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };

  const job = await prisma.job.findFirst({
    where: { id, organizationId: orgId },
    include: { invoice: true, machines: true, equipment: true, quote: { include: { lines: true } } },
  });
  if (!job) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  return { orgId, job };
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await requireJob(id);
  if (result.error) return result.error;
  const { orgId, job } = result;

  const body = await req.json();
  const title = String(body.title || "").trim();
  const customerId = String(body.customerId || "");
  if (!title || !customerId) {
    return NextResponse.json({ error: "Job title and customer are required." }, { status: 400 });
  }

  const customer = await prisma.customer.findFirst({ where: { id: customerId, organizationId: orgId, archivedAt: null } });
  if (!customer) return NextResponse.json({ error: "Customer not found or archived." }, { status: 404 });

  // Machines: the first is the main machine, the rest are extras.
  const ids = requestedMachineIds(body);
  const found = ids.length ? await prisma.equipment.findMany({ where: { id: { in: ids }, organizationId: orgId } }) : [];
  if (found.length !== ids.length) return NextResponse.json({ error: "Equipment not found." }, { status: 404 });
  const ordered = ids.map((mid) => found.find((m) => m.id === mid)!);
  const [main, ...extras] = ordered;
  const quoteLines = job.quote?.lines || null;

  // Rates stay as agreed for machines already on the job. A newly added or swapped-in machine gets the rate
  // its quote gave it, or its saved rate if the quote didn't price it.
  const mainId = main?.id || null;
  const quotedEquipmentRate = mainId === (job.equipmentId || null)
    ? job.quotedEquipmentRate
    : main ? rateFor(main, quoteLines) : null;
  const existingExtras: Record<string, { rate: number | null; hours: number | null }> = Object.fromEntries(
    job.machines.map((m: any) => [m.equipmentId, { rate: m.rate, hours: m.hours }]),
  );

  // Status: a job is completed only through "Finish job", which records the hours and updates hour meters.
  const wasCompleted = job.status === "Completed";
  let status = STATUSES.includes(body.status) ? body.status : job.status || "Scheduled";
  if (status === "Completed" && !wasCompleted) {
    return NextResponse.json({ error: "Use \"Finish job\" to complete a job, so the hours are recorded and the hour meters update." }, { status: 400 });
  }
  if (!STATUSES.includes(status)) status = "Scheduled";
  const reopened = wasCompleted && status !== "Completed";

  // A day left unchanged keeps the time already on the job.
  const tz = requestTimeZone(req);
  const start = parseDay(body.startDate, tz, job.startDate);
  const end = parseDay(body.endDate, tz, job.endDate);
  if (start && end && end < start) {
    return NextResponse.json({ error: "End date cannot be before the start date." }, { status: 400 });
  }

  if (!wasCompleted || reopened) {
    const conflict = await findMachineConflict(prisma, orgId, ids, start, end, id);
    if (conflict && !body.override) {
      return NextResponse.json({ error: `Equipment already scheduled in that window ("${conflict.title}")`, conflictId: conflict.id }, { status: 409 });
    }
  }

  const location = body.location?.trim() || null;
  const addressChanged = location !== (job.location || null);

  // Actual usage can be corrected on a completed job. Hour meters move by the difference.
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const usage: Record<string, number | null> = {};
  const meterDelta: Record<string, number> = {};
  const extraHours: Record<string, number | null> = {};
  if (wasCompleted && !reopened) {
    for (const key of ["actualHours", "actualAttachmentHours", "drivingHours", "fuelLiters", "fuelCost"] as const) {
      if (!(key in body)) continue;
      const v = num(body[key]);
      if (v != null && (isNaN(v) || v < 0)) return NextResponse.json({ error: "Hours and fuel must be non-negative numbers." }, { status: 400 });
      usage[key] = v;
    }
    if ("actualHours" in usage && mainId && mainId === job.equipmentId) {
      const delta = (usage.actualHours || 0) - (job.actualHours || 0);
      if (delta) meterDelta[mainId] = delta;
    }
    if (body.machineHours && typeof body.machineHours === "object") {
      for (const m of extras) {
        if (!(m.id in body.machineHours)) continue;
        const v = num(body.machineHours[m.id]);
        if (v != null && (isNaN(v) || v < 0)) return NextResponse.json({ error: "Machine hours must be non-negative numbers." }, { status: 400 });
        extraHours[m.id] = v;
        const delta = (v || 0) - (existingExtras[m.id]?.hours || 0);
        if (delta) meterDelta[m.id] = (meterDelta[m.id] || 0) + delta;
      }
    }
  }
  const meterUpdates: { id: string; hourMeter: number }[] = [];
  for (const [mid, delta] of Object.entries(meterDelta)) {
    const m = ordered.find((x) => x.id === mid);
    if (!m) continue;
    const next = Math.max(0, (m.hourMeter ?? 0) + delta);
    if (delta > 0) {
      const check = validateHourMeterUpdate(m.hourMeter, next);
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
    }
    meterUpdates.push({ id: mid, hourMeter: next });
  }

  let crewError: string | null = null;
  const updated = await prisma.$transaction(async (tx) => {
    crewError = await saveJobCrew(tx, orgId, id, body.crew);
    // Crew hours can be corrected on a completed job, like machine hours.
    if (!crewError && wasCompleted && !reopened) crewError = await saveCrewHours(tx, id, body.crewHours, jobDays(start, end));
    if (crewError) throw new Error("crew");
    await tx.jobMachine.deleteMany({ where: { jobId: id, equipmentId: { notIn: extras.map((m) => m.id) } } });
    for (const m of extras) {
      const prev = existingExtras[m.id];
      await tx.jobMachine.upsert({
        where: { jobId_equipmentId: { jobId: id, equipmentId: m.id } },
        create: { jobId: id, equipmentId: m.id, rate: rateFor(m, quoteLines), hours: extraHours[m.id] ?? null },
        update: m.id in extraHours ? { hours: extraHours[m.id] } : { rate: prev?.rate ?? rateFor(m, quoteLines) },
      });
    }
    for (const u of meterUpdates) await tx.equipment.update({ where: { id: u.id }, data: { hourMeter: u.hourMeter } });
    return tx.job.update({
      where: { id },
      data: {
        title,
        customerId,
        equipmentId: mainId,
        quotedEquipmentRate,
        status,
        completedAt: reopened ? null : undefined,
        startDate: start,
        endDate: end,
        location,
        latitude: addressChanged ? null : job.latitude,
        longitude: addressChanged ? null : job.longitude,
        notes: body.notes || null,
        ...usage,
      },
      include: { customer: true, equipment: true, machines: { include: { equipment: true } }, invoice: { select: { id: true, number: true, status: true } }, ...jobCrewInclude },
    });
  }).catch((e) => { if (crewError) return null; throw e; });
  if (!updated) return NextResponse.json({ error: crewError }, { status: 400 });

  const invoiceNote = wasCompleted && job.invoice && (Object.keys(usage).length || Object.keys(extraHours).length || Array.isArray(body.crewHours))
    ? `Saved. Invoice ${job.invoice.number} was not changed; edit it on the Invoices page if the amounts should change.`
    : undefined;
  return NextResponse.json({ ...updated, notice: invoiceNote });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await requireJob(id);
  if (result.error) return result.error;
  const { job } = result;

  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "true";

  if (job.invoice && !force) {
    return NextResponse.json({ error: "This job has an invoice. Confirm to permanently delete the job and its invoice.", requiresForce: true }, { status: 409 });
  }
  if (job.status === "Completed" && !force) {
    return NextResponse.json({ error: "This job is completed. Confirm to permanently delete it and any related records.", requiresForce: true }, { status: 409 });
  }

  if (force) {
    await prisma.$transaction(async (tx) => {
      if (job.invoice) {
        await tx.payment.deleteMany({ where: { invoiceId: job.invoice.id } });
        await tx.invoiceLine.deleteMany({ where: { invoiceId: job.invoice.id } });
        await tx.invoice.delete({ where: { id: job.invoice.id } });
      }
      await tx.job.delete({ where: { id } });
    });
  } else {
    await prisma.job.delete({ where: { id } });
  }

  return NextResponse.json({ ok: true });
}
