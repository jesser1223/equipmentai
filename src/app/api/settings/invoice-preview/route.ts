import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { buildBrandedPdf, loadLogo, pdfDate } from "@/lib/branded-pdf";

/** A sample invoice with the company's own name, logo and settings, so they can see what customers get. */
export async function GET() {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  const orgId = (session?.user as any)?.organizationId as string | undefined;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const org = await prisma.organization.findUnique({ where: { id: orgId } });
  if (!org) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const lines = [
    { description: "Excavator (EX-308)", quantity: 8, unit: "hours", rate: 145, amount: 1160 },
    { description: "Dump truck (DT-064)", quantity: 6.5, unit: "hours", rate: 125, amount: 812.5 },
    { description: "Mobilization (float in and out)", quantity: 1, unit: "each", rate: 175, amount: 175 },
  ];
  const subtotal = lines.reduce((t, l) => t + l.amount, 0);
  const taxAmount = Math.round(subtotal * org.taxRate * 100) / 100;
  const now = new Date();
  const pdf = await buildBrandedPdf(
    {
      kind: "INVOICE",
      number: `${org.invoicePrefix}-SAMPLE`,
      meta: [["Issued", pdfDate(now)], ["Due", pdfDate(new Date(now.getTime() + 30 * 86400000))]],
      org,
      customer: { name: "Sample Customer", company: "Sample Homes Ltd.", address: "123 Main St, Barrie, ON", email: "customer@example.com" },
      job: { title: "Basement excavation", location: "14 Ferndale Dr S, Barrie", date: `Work date: ${pdfDate(now)}` },
      lines, subtotal, taxRate: org.taxRate, taxAmount, total: subtotal + taxAmount,
      notes: org.defaultNotes || "Thank you for your business.",
    },
    await loadLogo(org),
  );
  return new NextResponse(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="sample-invoice.pdf"` } });
}
