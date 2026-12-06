import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { quoteTaxAmount, quoteTotal, normalizeTaxRate } from "@/lib/quotes";
import { normalizeQuoteLines } from "@/lib/quote-lines";
import { allocateQuoteNumber } from "@/lib/numbering";
import { parseDay, requestTimeZone } from "@/lib/dates";

export async function GET() {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const quotes = await prisma.quote.findMany({
    where: { organizationId: orgId },
    include: { customer: true, lines: true, job: true },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(quotes);
}

export async function POST(req: Request) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const number = await allocateQuoteNumber(prisma, orgId);

    const lines = await normalizeQuoteLines(orgId, body.lines || []);
    const subtotal = Math.round(lines.reduce((sum, l) => sum + l.amount, 0) * 100) / 100;
    const taxRate = normalizeTaxRate(Number(body.taxRate) || 0);
    const taxAmount = quoteTaxAmount(subtotal, taxRate);
    const total = quoteTotal(subtotal, taxRate);

    const quote = await prisma.quote.create({
      data: {
        number,
        status: body.status || "Draft",
        jobName: body.jobName,
        location: body.location || null,
        proposedDate: parseDay(body.proposedDate, requestTimeZone(req)),
        notes: body.notes || null,
        subtotal,
        taxRate,
        taxAmount,
        total,
        organization: { connect: { id: orgId } },
        customer: { connect: { id: body.customerId } },
        lines: {
          create: lines.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            unit: l.unit,
            rate: l.rate,
            amount: l.amount,
            equipmentId: l.equipmentId,
            attachmentId: l.attachmentId,
            lineType: l.lineType,
            billingMethod: l.billingMethod,
            attachmentName: l.attachmentName,
          })),
        },
      },
      include: { lines: true, customer: true },
    });
    return NextResponse.json(quote, { status: 201 });
  } catch (e: any) {
    console.error(e);
    return NextResponse.json({ error: "Failed to create quote" }, { status: 400 });
  }
}
