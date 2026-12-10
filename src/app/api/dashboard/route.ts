import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { computeServiceStatus } from "@/lib/maintenance";
import { requestTimeZone } from "@/lib/dates";
import { localDayOf, todayIn, zonedTime } from "@/lib/assistant-nlu";
import { jobMachinesInclude, machinesOf } from "@/lib/job-machines";

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function GET(req: Request) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // "Today" and "this month" are the user's own, not the server's (which runs on UTC).
  const tz = requestTimeZone(req);
  const today = todayIn(tz);
  const todayStart = zonedTime(today, null, tz);
  const todayEnd = new Date(zonedTime({ ...today, d: today.d + 1 }, null, tz).getTime() - 1);

  const equipment = await prisma.equipment.findMany({
    where: { organizationId: orgId },
    include: {
      maintenanceRecords: { orderBy: { serviceDate: "desc" }, take: 1 },
    },
  });

  let overdueMaintenance = 0;
  let dueSoonMaintenance = 0;
  for (const eq of equipment) {
    const status = computeServiceStatus(eq);
    if (status === "Overdue") overdueMaintenance++;
    else if (status === "Due soon") dueSoonMaintenance++;
  }

  const [
    activeJobs,
    jobsToday,
    unassignedJobs,
    equipmentAvailable,
    unpaidInvoices,
    outstanding,
    todayJobsList,
    recentCompleted,
    recentMaintenance,
    recentQuotes,
    recentInvoices,
  ] = await Promise.all([
    prisma.job.count({ where: { organizationId: orgId, status: { in: ["Scheduled", "In Progress"] } } }),
    prisma.job.count({
      where: {
        organizationId: orgId,
        status: { in: ["Scheduled", "In Progress"] },
        OR: [
          { startDate: { gte: todayStart, lte: todayEnd } },
          { endDate: { gte: todayStart, lte: todayEnd } },
        ],
      },
    }),
    prisma.job.count({
      where: { organizationId: orgId, status: { in: ["Scheduled", "In Progress"] }, equipmentId: null, machines: { none: {} } },
    }),
    prisma.equipment.count({ where: { organizationId: orgId, status: "Available" } }),
    prisma.invoice.count({ where: { organizationId: orgId, status: { notIn: ["Paid", "Void", "Draft"] } } }),
    prisma.invoice.aggregate({
      where: { organizationId: orgId, status: { notIn: ["Paid", "Void", "Draft"] } },
      _sum: { total: true, amountPaid: true },
    }),
    prisma.job.findMany({
      where: {
        organizationId: orgId,
        status: { in: ["Scheduled", "In Progress"] },
        OR: [
          { startDate: { gte: todayStart, lte: todayEnd } },
          { endDate: { gte: todayStart, lte: todayEnd } },
        ],
      },
      include: { customer: true, equipment: true, machines: { include: { equipment: { select: { name: true, unitNumber: true } } } } },
      orderBy: { startDate: "asc" },
      take: 10,
    }),
    prisma.job.findMany({
      where: { organizationId: orgId, status: "Completed" },
      orderBy: { completedAt: "desc" },
      take: 5,
      include: { customer: true },
    }),
    prisma.maintenanceRecord.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { equipment: { select: { name: true, unitNumber: true } } },
    }),
    prisma.quote.findMany({
      where: { organizationId: orgId, status: "Accepted" },
      orderBy: { updatedAt: "desc" },
      take: 5,
      include: { customer: true },
    }),
    prisma.invoice.findMany({
      where: { organizationId: orgId, status: { notIn: ["Draft", "Void"] } },
      orderBy: { issueDate: "desc" },
      take: 5,
      include: { customer: true },
    }),
  ]);

  const outstandingBalance = Math.max(0, (outstanding._sum.total || 0) - (outstanding._sum.amountPaid || 0));

  const attention: { type: string; label: string; href: string; count?: number }[] = [];
  if (unassignedJobs > 0) attention.push({ type: "unassigned", label: `${unassignedJobs} job${unassignedJobs === 1 ? "" : "s"} need equipment`, href: "/schedule", count: unassignedJobs });
  if (overdueMaintenance > 0) attention.push({ type: "overdue-maint", label: `${overdueMaintenance} equipment overdue for service`, href: "/equipment", count: overdueMaintenance });
  if (dueSoonMaintenance > 0) attention.push({ type: "due-soon", label: `${dueSoonMaintenance} equipment due soon`, href: "/equipment", count: dueSoonMaintenance });
  if (unpaidInvoices > 0) attention.push({ type: "overdue-invoice", label: `${unpaidInvoices} unpaid invoice${unpaidInvoices === 1 ? "" : "s"}`, href: "/invoices", count: unpaidInvoices });
  const draftInvoices = await prisma.invoice.count({ where: { organizationId: orgId, status: "Draft" } });
  if (draftInvoices > 0) attention.push({ type: "draft-invoice", label: `${draftInvoices} draft invoice${draftInvoices === 1 ? "" : "s"} to review and issue`, href: "/invoices", count: draftInvoices });

  const activity = [
    ...recentCompleted.map((j) => ({ type: "job-completed", label: `Job completed: ${j.title}`, time: j.completedAt || j.updatedAt, href: "/schedule" })),
    ...recentMaintenance.map((m) => ({ type: "maintenance", label: `Maintenance: ${m.equipment?.name || "Equipment"}`, time: m.createdAt, href: "/maintenance" })),
    ...recentQuotes.map((q) => ({ type: "quote", label: `Quote accepted: ${q.number}`, time: q.updatedAt, href: "/quotes" })),
    ...recentInvoices.map((i) => ({ type: "invoice", label: `Invoice ${i.number} issued`, time: i.issueDate, href: "/invoices" })),
  ]
    .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
    .slice(0, 8);

  // ---- Money: this month vs last, the last six months, and what each machine earned. ----
  const monthStart = (back: number) => {
    const m0 = today.m - 1 - back;
    const y = today.y + Math.floor(m0 / 12);
    const m = ((m0 % 12) + 12) % 12 + 1;
    return zonedTime({ y, m, d: 1 }, null, tz);
  };
  const sixAgo = monthStart(5);
  const thisMonth = monthStart(0);
  const now = new Date();
  const [issued, payments, open, drafts, monthJobs, recentUse] = await Promise.all([
    prisma.invoice.findMany({ where: { organizationId: orgId, status: { notIn: ["Draft", "Void"] }, issueDate: { gte: sixAgo } }, select: { issueDate: true, total: true } }),
    prisma.payment.findMany({ where: { invoice: { organizationId: orgId }, paidAt: { gte: sixAgo } }, select: { paidAt: true, amount: true } }),
    prisma.invoice.findMany({ where: { organizationId: orgId, status: { notIn: ["Paid", "Void", "Draft"] } }, select: { total: true, amountPaid: true, dueDate: true, status: true } }),
    prisma.invoice.aggregate({ where: { organizationId: orgId, status: "Draft" }, _sum: { total: true }, _count: true }),
    prisma.job.findMany({ where: { organizationId: orgId, status: "Completed", completedAt: { gte: thisMonth } }, include: jobMachinesInclude }),
    prisma.job.findMany({
      where: {
        organizationId: orgId, status: { not: "Cancelled" },
        startDate: { gte: new Date(now.getTime() - 30 * 86400000), lte: new Date(now.getTime() + 7 * 86400000) },
      },
      select: { equipmentId: true, machines: { select: { equipmentId: true } } },
    }),
  ]);
  const key = (d: Date) => { const l = localDayOf(d, tz); return `${l.y}-${String(l.m).padStart(2, "0")}`; };
  const months = Array.from({ length: 6 }, (_, i) => {
    const start = monthStart(5 - i);
    const l = localDayOf(start, tz);
    return { key: `${l.y}-${String(l.m).padStart(2, "0")}`, label: start.toLocaleDateString("en-CA", { month: "short", timeZone: tz }), invoiced: 0, collected: 0 };
  });
  const byKey = new Map(months.map((m) => [m.key, m]));
  for (const i of issued) { const m = byKey.get(key(i.issueDate)); if (m) m.invoiced += i.total; }
  for (const p of payments) { const m = byKey.get(key(p.paidAt)); if (m) m.collected += p.amount; }
  for (const m of months) { m.invoiced = round2(m.invoiced); m.collected = round2(m.collected); }
  // Fair comparison: this month so far vs the same days of last month.
  const lastStart = monthStart(1);
  const lastSameDay = new Date(Math.min(zonedTime({ y: localDayOf(lastStart, tz).y, m: localDayOf(lastStart, tz).m, d: today.d + 1 }, null, tz).getTime(), thisMonth.getTime()));
  const inLast = (d: Date) => d >= lastStart && d < lastSameDay;
  const lastSoFar = {
    invoiced: round2(issued.filter((i) => inLast(i.issueDate)).reduce((t, i) => t + i.total, 0)),
    collected: round2(payments.filter((p) => inLast(p.paidAt)).reduce((t, p) => t + p.amount, 0)),
  };
  const owed = open.reduce((t, i) => t + Math.max(0, i.total - i.amountPaid), 0);
  const overdue = open
    .filter((i) => i.status === "Overdue" || (i.dueDate && i.dueDate < todayStart))
    .reduce((t, i) => t + Math.max(0, i.total - i.amountPaid), 0);

  const used = new Set(recentUse.flatMap((j) => [j.equipmentId, ...j.machines.map((m) => m.equipmentId)]).filter(Boolean) as string[]);
  const earned = new Map<string, { hours: number; amount: number }>();
  for (const job of monthJobs) {
    for (const m of machinesOf(job)) {
      const e = earned.get(m.equipmentId) || { hours: 0, amount: 0 };
      e.hours += m.hours || 0;
      e.amount += (m.hours || 0) * (m.rate || 0);
      earned.set(m.equipmentId, e);
    }
  }
  const fleet = equipment
    .filter((eq) => eq.status !== "Inactive")
    .map((eq) => {
      const e = earned.get(eq.id) || { hours: 0, amount: 0 };
      return { id: eq.id, name: eq.name, unitNumber: eq.unitNumber, status: eq.status, hours: round2(e.hours), earned: round2(e.amount), idle: !used.has(eq.id) && e.hours === 0 };
    })
    .sort((a, b) => b.earned - a.earned || b.hours - a.hours);

  const money = {
    currency: (await prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } }))?.currency || "CAD",
    months,
    thisMonth: months[5],
    lastMonth: months[4],
    lastMonthSoFar: lastSoFar,
    owed: round2(owed),
    overdue: round2(overdue),
    drafts: { count: drafts._count, total: round2(drafts._sum.total || 0) },
  };

  return NextResponse.json({
    money,
    fleet,
    activeJobs,
    jobsToday,
    unassignedJobs,
    equipmentAvailable,
    overdueMaintenance,
    dueSoonMaintenance,
    unpaidInvoices,
    outstandingBalance,
    todayJobs: todayJobsList.map((j) => ({
      id: j.id,
      title: j.title,
      status: j.status,
      startDate: j.startDate,
      location: j.location,
      customer: j.customer?.name || null,
      customerPhone: j.customer?.phone || null,
      equipment: [j.equipment, ...j.machines.map((m) => m.equipment)].filter(Boolean).map((e) => `${e!.name} (${e!.unitNumber})`).join(", ") || null,
      hasEquipment: !!j.equipmentId || j.machines.length > 0,
    })),
    attention,
    recentActivity: activity,
    note: "Recent activity is built from the latest records on jobs, maintenance, quotes, and invoices. It is not a complete audit log.",
  });
}
