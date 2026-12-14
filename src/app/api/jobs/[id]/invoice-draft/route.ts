import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { calculateJobCharges } from "@/lib/job-billing";
import { allocateInvoiceNumber } from "@/lib/numbering";
import { extraMachineCharges, machinesOf } from "@/lib/job-machines";
import { crewOf, jobCrewInclude, labourCharges } from "@/lib/crew";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const job = await prisma.job.findFirst({
    where: { id, organizationId: orgId },
    include: { equipment: true, invoice: true, customer: true, machines: { include: { equipment: true }, orderBy: { createdAt: "asc" } }, ...jobCrewInclude },
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (job.status !== "Completed") {
    return NextResponse.json({ error: "Only completed jobs can be invoiced." }, { status: 400 });
  }
  if (job.invoice) {
    return NextResponse.json({ error: "This job already has an invoice.", invoiceId: job.invoice.id }, { status: 409 });
  }

  const org = await prisma.organization.findUnique({ where: { id: orgId } });
  if (!org) return NextResponse.json({ error: "Organization not found" }, { status: 404 });

  const attachments = Array.isArray(job.attachmentUsage)
    ? (job.attachmentUsage as any[]).map((a) => ({
        id: a.id,
        name: a.name,
        rate: Number(a.rate) || 0,
        hours: Number(a.hours ?? a.quantity) || 0,
      }))
    : [];

  // Jobs booked from a quote keep the quoted rate; jobs booked directly use the
  // machine's saved hourly rate. Never invent a rate: stop if neither exists.
  const equipmentRate = job.quotedEquipmentRate ?? (job.equipment?.hourlyRate || null);
  if (job.equipmentId && !equipmentRate) {
    return NextResponse.json({
      error: `Cannot create draft. ${job.equipment?.name || "This machine"} has no hourly rate saved. Add the rate on the Equipment page first.`,
      missing: ["equipment rate"],
    }, { status: 400 });
  }

  const unpriced = machinesOf(job).find((m) => !m.primary && (m.hours || 0) > 0 && !m.rate);
  if (unpriced) {
    return NextResponse.json({
      error: `Cannot create draft. ${unpriced.name} has no hourly rate saved. Add the rate on the Equipment page first.`,
      missing: ["equipment rate"],
    }, { status: 400 });
  }

  // Crew billed as labour need hours and a charge rate; never bill a guess.
  const crew = labourCharges(crewOf(job));
  if (crew.missing.length) {
    return NextResponse.json({
      error: `Cannot create draft. ${crew.missing[0][0].toUpperCase()}${crew.missing[0].slice(1)} ${crew.missing[0].endsWith("hours") ? "aren't entered" : "isn't set"}. Edit the job to fix it, or mark them as included in the machine rate.`,
      missing: crew.missing,
    }, { status: 400 });
  }

  const calc = calculateJobCharges({
    equipmentName: job.equipment?.name,
    equipmentUnit: job.equipment?.unitNumber,
    equipmentRate: equipmentRate ?? undefined,
    actualHours: job.actualHours,
    attachments,
    extraMachines: extraMachineCharges(job),
    labour: crew.labour,
    fuelCost: job.fuelCost,
    taxRate: org.taxRate || 0,
  });

  if (calc.lines.length === 0) {
    return NextResponse.json({
      error: "Cannot create draft. Missing required billing information.",
      missing: calc.missing,
    }, { status: 400 });
  }

  const invoice = await prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.create({
      data: {
        number: await allocateInvoiceNumber(tx, orgId),
        status: "Draft",
        organizationId: orgId,
        customerId: job.customerId,
        jobId: job.id,
        notes: job.completionNotes || org.defaultNotes,
        subtotal: calc.subtotal,
        taxRate: calc.taxRate,
        taxAmount: calc.taxAmount,
        total: calc.total,
        lines: { create: calc.lines },
      },
      include: { lines: true, customer: true },
    });
    return inv;
  });

  return NextResponse.json({ invoice, missing: calc.missing });
}
