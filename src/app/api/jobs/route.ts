import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { findMachineConflict, requestedMachineIds } from "@/lib/job-machines";
import { parseDay, requestTimeZone } from "@/lib/dates";
import { jobCrewInclude } from "@/lib/crew";
import { saveJobCrew } from "@/lib/crew-db";

export async function GET() {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const jobs = await prisma.job.findMany({
    where: { organizationId: orgId },
    include: {
      customer: true,
      equipment: true,
      machines: { include: { equipment: true }, orderBy: { createdAt: "asc" } },
      invoice: { select: { id: true, number: true, status: true } },
      ...jobCrewInclude,
    },
    orderBy: { startDate: "asc" },
  });
  return NextResponse.json(jobs);
}

export async function POST(req: Request) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const title = String(body.title || "").trim();
  if (!title) return NextResponse.json({ error: "Job title is required." }, { status: 400 });
  const customer = await prisma.customer.findFirst({
    where: { id: body.customerId, organizationId: orgId, archivedAt: null },
  });
  if (!customer) return NextResponse.json({ error: "Customer not found or archived." }, { status: 400 });

  const tz = requestTimeZone(req);
  const start = parseDay(body.startDate, tz);
  const end = parseDay(body.endDate, tz);
  if (start && end && end < start) return NextResponse.json({ error: "End date cannot be before the start date." }, { status: 400 });

  // Every machine on the job: the first is the main machine, the rest are extras.
  const ids = requestedMachineIds(body);
  const machines = ids.length ? await prisma.equipment.findMany({ where: { id: { in: ids }, organizationId: orgId } }) : [];
  if (machines.length !== ids.length) return NextResponse.json({ error: "Equipment not found." }, { status: 400 });
  const ordered = ids.map((id) => machines.find((m) => m.id === id)!);

  const conflict = await findMachineConflict(prisma, orgId, ids, start, end);
  if (conflict && !body.override) {
    return NextResponse.json({ error: `Equipment already scheduled in that window ("${conflict.title}")`, conflictId: conflict.id }, { status: 409 });
  }

  const [main, ...extras] = ordered;
  let crewError: string | null = null;
  const job = await prisma.$transaction(async (tx) => {
  const created = await tx.job.create({
    data: {
      title,
      organizationId: orgId,
      customerId: customer.id,
      equipmentId: main?.id || null,
      // Lock in each machine's rate at booking so the invoice uses the agreed price.
      quotedEquipmentRate: main?.hourlyRate ? main.hourlyRate : null,
      machines: extras.length ? { create: extras.map((m) => ({ equipmentId: m.id, rate: m.hourlyRate || null })) } : undefined,
      startDate: start,
      endDate: end,
      location: body.location?.trim() || null,
      notes: body.notes || null,
      status: "Scheduled",
    },
    include: { customer: true, equipment: true, machines: { include: { equipment: true } } },
  });
    crewError = await saveJobCrew(tx, orgId, created.id, body.crew);
    if (crewError) throw new Error("crew");
    return created;
  }).catch((e) => { if (crewError) return null; throw e; });
  if (!job) return NextResponse.json({ error: crewError }, { status: 400 });

  return NextResponse.json(job);
}
