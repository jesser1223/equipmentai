import { buildBrandedPdf, loadLogo, pdfDate } from "./branded-pdf";

export async function buildQuotePdf(quote: any): Promise<Uint8Array> {
  const org = quote.organization || {};
  const meta: [string, string][] = [["Date", pdfDate(quote.sentAt || quote.createdAt)]];
  if (quote.expiresAt) meta.push(["Valid until", pdfDate(quote.expiresAt)]);
  if (quote.proposedDate) meta.push(["Proposed start", pdfDate(quote.proposedDate)]);
  return buildBrandedPdf(
    {
      kind: "QUOTE",
      number: quote.number,
      meta,
      org,
      customer: quote.customer || null,
      job: { title: quote.jobName, location: quote.location },
      lines: (quote.lines || []).map((l: any) => ({ ...l, description: l.attachmentName && !String(l.description).includes(l.attachmentName) ? `${l.description} (${l.attachmentName})` : l.description })),
      subtotal: quote.subtotal,
      taxRate: quote.taxRate,
      taxAmount: quote.taxAmount,
      total: quote.total,
      notes: quote.notes,
    },
    await loadLogo(org),
  );
}
