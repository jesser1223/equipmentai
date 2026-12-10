import { buildBrandedPdf, loadLogo, pdfDate } from "./branded-pdf";

export async function buildInvoicePdf(invoice: any): Promise<Uint8Array> {
  const org = invoice.organization || {};
  const paid = (invoice.payments || []).reduce((s: number, p: any) => s + p.amount, 0);
  const meta: [string, string][] = [["Issued", pdfDate(invoice.issueDate)]];
  if (invoice.dueDate) meta.push(["Due", pdfDate(invoice.dueDate)]);
  return buildBrandedPdf(
    {
      kind: "INVOICE",
      number: invoice.number,
      meta,
      org,
      customer: invoice.customer || null,
      job: invoice.job ? { title: invoice.job.title, location: invoice.job.location, date: invoice.job.startDate ? `Work date: ${pdfDate(invoice.job.startDate)}` : null } : null,
      lines: invoice.lines || [],
      subtotal: invoice.subtotal,
      taxRate: invoice.taxRate,
      taxAmount: invoice.taxAmount,
      total: invoice.total,
      paid,
      notes: invoice.notes,
      stamp: invoice.status === "Paid" || (invoice.total > 0 && paid >= invoice.total) ? "PAID" : null,
    },
    await loadLogo(org),
  );
}
