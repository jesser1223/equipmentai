import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { validateQuoteConversion } from "@/lib/quotes";
import { prisma } from "@/lib/prisma";
import { rateFor } from "@/lib/job-machines";
import { parseDay, requestTimeZone } from "@/lib/dates";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json();

  try {
    const job = await prisma.$transaction(async (tx) => {
      const quote = await tx.quote.findFirst({
        where: { id, organizationId: orgId },
        include: { job: true, lines: true, customer: true },
      });
      if (!quote) throw new Error("NOT_FOUND");
      if (quote.customer.archivedAt) throw new Error("Customer is archived and cannot be used for new work.");

      const check = validateQuoteConversion(quote, body);
      if (typeof check === "string") throw new Error(check);

      // Main machine: the one chosen, else the first quoted machine. A chosen machine the quote didn't list takes the
      // first quoted machine's place. Every other quoted machine comes along as an extra.
      const quotedIds = [...new Set(quote.lines.filter((l) => l.lineType === "equipment" && l.equipmentId).map((l) => l.equipmentId as string))];
      const rest = check.equipmentId && !quotedIds.includes(check.equipmentId) ? quotedIds.slice(1) : quotedIds;
      const ids = [...new Set([check.equipmentId, ...rest].filter(Boolean) as string[])];
      const machines = ids.length ? await tx.equipment.findMany({ where: { id: { in: ids }, organizationId: orgId } }) : [];
      if (check.equipmentId && !machines.some((m) => m.id === check.equipmentId)) throw new Error("Equipment not found.");
      const ordered = ids.map((mid) => machines.find((m) => m.id === mid)).filter(Boolean) as typeof machines;
      const [main, ...extras] = ordered;

      const tz = requestTimeZone(req);
      const start = parseDay(check.startDate, tz) as Date;
      const end = parseDay(check.endDate, tz);
      const existing = await tx.job.findUnique({ where: { quoteId: id } });
      if (existing) throw new Error("This quote has already been converted to a job.");

      return tx.job.create({
        data: {
          title: quote.jobName,
          organizationId: orgId,
          customerId: quote.customerId,
          quoteId: quote.id,
          equipmentId: main?.id || null,
          startDate: start,
          endDate: end,
          location: check.location,
          notes: body.notes ?? quote.notes,
          status: "Scheduled",
          quotedEquipmentRate: main ? rateFor(main, quote.lines) : null,
          machines: extras.length ? { create: extras.map((m) => ({ equipmentId: m.id, rate: rateFor(m, quote.lines) })) } : undefined,
          attachmentUsage: quote.lines
            .filter((l) => l.lineType === "attachment" && l.attachmentId)
            .map((l) => ({
              id: l.attachmentId,
              name: l.attachmentName || l.description,
              rate: l.rate,
              hours: l.quantity,
              quantity: l.quantity,
              unit: l.unit,
              amount: l.amount,
              billingMethod: l.billingMethod,
            })),
        },
        include: { customer: true, equipment: true, quote: true, machines: { include: { equipment: true } } },
      });
    });

    return NextResponse.json(job, { status: 201 });
  } catch (err: any) {
    if (err.message === "NOT_FOUND") return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (err.code === "P2002") {
      return NextResponse.json({ error: "This quote has already been converted to a job." }, { status: 409 });
    }
    return NextResponse.json({ error: err.message || "Could not convert quote." }, { status: 400 });
  }
}
