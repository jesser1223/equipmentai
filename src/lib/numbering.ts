import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Reserve the next invoice number for a company. Advances the company's counter
 * and skips numbers that already exist (for example ones created before the counter
 * was kept in step), so two invoices never share a number.
 */
export async function allocateInvoiceNumber(db: Db, organizationId: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const org = await db.organization.update({
      where: { id: organizationId },
      data: { nextInvoiceNum: { increment: 1 } },
      select: { invoicePrefix: true, nextInvoiceNum: true },
    });
    const number = `${org.invoicePrefix || "INV"}-${String(org.nextInvoiceNum - 1).padStart(4, "0")}`;
    const taken = await db.invoice.findFirst({ where: { organizationId, number }, select: { id: true } });
    if (!taken) return number;
  }
  throw new Error("Could not allocate an invoice number.");
}

/**
 * Quote numbers are unique across the whole database (not per company), so start
 * from this company's count and move forward until a free number is found.
 */
export async function allocateQuoteNumber(db: Db, organizationId: string) {
  const count = await db.quote.count({ where: { organizationId } });
  for (let n = count + 1; n < count + 10000; n++) {
    const number = `Q-${String(n).padStart(4, "0")}`;
    const taken = await db.quote.findUnique({ where: { number }, select: { id: true } });
    if (!taken) return number;
  }
  throw new Error("Could not allocate a quote number.");
}
