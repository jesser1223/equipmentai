import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { SAMPLE_TAG } from "@/lib/sample-data";
import type { SetupStatus } from "@/lib/setup";

/** Exactly how far the company is with setup. Sample data is never counted. */
export async function GET() {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  const organizationId = (session?.user as any)?.organizationId as string | undefined;
  if (!organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // "notes is empty OR doesn't contain the tag": a plain NOT would also skip records with no notes at all.
  const real = { organizationId, OR: [{ notes: null }, { NOT: { notes: { contains: SAMPLE_TAG } } }] };
  const [org, machines, crewCount, crewOnApp, customers, jobs, quotes, issued, drafts, finishedNotInvoiced, openJobs, sample] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true, address: true, phone: true, email: true, logoUrl: true, gstNumber: true, paymentTerms: true, taxRate: true } }),
    prisma.equipment.findMany({ where: { ...real, status: { not: "Inactive" } }, select: { id: true, name: true, hourlyRate: true, dailyRate: true }, orderBy: { createdAt: "asc" } }),
    prisma.employee.count({ where: { ...real, active: true } }),
    prisma.employee.count({ where: { ...real, active: true, userId: { not: null } } }),
    prisma.customer.count({ where: { ...real, archivedAt: null } }),
    prisma.job.count({ where: real }),
    prisma.quote.count({ where: real }),
    prisma.invoice.count({ where: { ...real, status: { notIn: ["Draft", "Void"] } } }),
    prisma.invoice.count({ where: { ...real, status: "Draft" } }),
    prisma.job.count({ where: { ...real, status: "Completed", invoice: null } }),
    prisma.job.count({ where: { ...real, status: { in: ["Scheduled", "In Progress"] } } }),
    prisma.customer.count({ where: { organizationId, notes: { contains: SAMPLE_TAG } } }),
  ]);
  const has = (v?: string | null) => !!v && v.trim().length > 0;

  const status: SetupStatus = {
    company: {
      name: has(org?.name), address: has(org?.address), phone: has(org?.phone), email: has(org?.email),
      logo: has(org?.logoUrl), gstNumber: has(org?.gstNumber), paymentTerms: has(org?.paymentTerms), taxRate: org?.taxRate ?? 0,
    },
    // A machine needs an hourly rate to be billed (jobs are invoiced by the hour).
    machines: { count: machines.length, missingRate: machines.filter((m) => !(m.hourlyRate > 0)).map((m) => ({ id: m.id, name: m.name })) },
    crew: { count: crewCount, onApp: crewOnApp },
    customers, jobs, quotes,
    invoices: { issued, drafts },
    finishedNotInvoiced, openJobs,
    hasSample: sample > 0,
  };
  return NextResponse.json(status);
}
