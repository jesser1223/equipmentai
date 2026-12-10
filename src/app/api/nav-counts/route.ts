import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { computeServiceStatus } from "@/lib/maintenance";
import { requestTimeZone } from "@/lib/dates";
import { todayIn, zonedTime } from "@/lib/assistant-nlu";

/** Small numbers for the sidebar: jobs today, overdue invoices, machines overdue for service. */
export async function GET(req: Request) {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  const organizationId = (session?.user as any)?.organizationId as string | undefined;
  if (!organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const tz = requestTimeZone(req);
  const today = todayIn(tz);
  const start = zonedTime(today, null, tz);
  // Same rule as the dashboard's "Jobs today", so the two numbers always agree.
  const end = new Date(zonedTime({ ...today, d: today.d + 1 }, null, tz).getTime() - 1);

  const [jobsToday, overdueInvoices, machines] = await Promise.all([
    prisma.job.count({ where: { organizationId, status: { in: ["Scheduled", "In Progress"] }, OR: [{ startDate: { gte: start, lte: end } }, { endDate: { gte: start, lte: end } }] } }),
    prisma.invoice.count({ where: { organizationId, status: { notIn: ["Paid", "Void", "Draft"] }, OR: [{ status: "Overdue" }, { dueDate: { lt: start } }] } }),
    prisma.equipment.findMany({ where: { organizationId, status: { not: "Inactive" } }, include: { maintenanceRecords: { orderBy: { serviceDate: "desc" }, take: 1 } } }),
  ]);
  const serviceOverdue = machines.filter((m) => computeServiceStatus(m) === "Overdue").length;
  return NextResponse.json({ schedule: jobsToday, invoices: overdueInvoices, maintenance: serviceOverdue });
}
