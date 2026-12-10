import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { buildQuotePdf } from "@/lib/quote-pdf";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const orgId = (session?.user as any)?.organizationId;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const quote = await prisma.quote.findFirst({ where: { id, organizationId: orgId }, include: { customer: true, lines: true, organization: true } });
  if (!quote) return NextResponse.json({ error: "Quote not found" }, { status: 404 });

  const pdf = await buildQuotePdf(quote);
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${new URL(req.url).searchParams.get("inline") ? "inline" : "attachment"}; filename="${quote.number}.pdf"`,
    },
  });
}
