import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { crewMember } from "@/lib/crew-guard";
import { cleanNotes } from "@/lib/branded-pdf";

/**
 * The signed-in crew member's jobs: open ones, plus anything finished in the last two weeks.
 * Only what someone on site needs. No prices, rates, invoices or other people's pay.
 */
export async function GET() {
  const r = await crewMember();
  if ("error" in r) return r.error;
  const { employee } = r;
  const since = new Date(Date.now() - 14 * 86400000);

  const jobs = await prisma.job.findMany({
    where: {
      organizationId: employee.organizationId,
      crew: { some: { employeeId: employee.id } },
      OR: [{ status: { in: ["Scheduled", "In Progress"] } }, { status: "Completed", completedAt: { gte: since } }],
    },
    select: {
      id: true, title: true, status: true, startDate: true, endDate: true, location: true, notes: true, completedAt: true,
      customer: { select: { name: true, phone: true } },
      equipment: { select: { name: true, unitNumber: true } },
      machines: { select: { equipment: { select: { name: true, unitNumber: true } } }, orderBy: { createdAt: "asc" } },
      crew: { select: { employeeId: true, hours: true, hoursLoggedAt: true, crewNote: true, employee: { select: { name: true, title: true } } }, orderBy: { createdAt: "asc" } },
      invoice: { select: { id: true } },
    },
    orderBy: { startDate: "asc" },
  });

  return NextResponse.json({
    me: { name: employee.name, title: employee.title, company: employee.organization.name, companyPhone: employee.organization.phone },
    jobs: jobs.map(({ crew, invoice, equipment, machines, ...j }) => {
      const mine = crew.find((c) => c.employeeId === employee.id)!;
      return {
        ...j,
        notes: cleanNotes(j.notes) || null,
        machines: [equipment, ...machines.map((m) => m.equipment)].filter(Boolean).map((m) => `${m!.name}${m!.unitNumber ? ` (${m!.unitNumber})` : ""}`),
        crewmates: crew.filter((c) => c.employeeId !== employee.id).map((c) => c.employee.title ? `${c.employee.name} (${c.employee.title})` : c.employee.name),
        myHours: mine.hours, myNote: mine.crewNote, loggedAt: mine.hoursLoggedAt,
        // Hours can be logged until the office finishes the job.
        canLog: j.status !== "Completed" && !invoice,
      };
    }),
  });
}
