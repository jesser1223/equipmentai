import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildBrandedPdf, cleanNotes } from "./branded-pdf";

const base = {
  kind: "INVOICE" as const,
  number: "INV-0001",
  meta: [["Issued", "Dec 9, 2026"]] as [string, string][],
  org: { name: "Test Co — “Quotes” & Sons", currency: "CAD", paymentTerms: "Net 30" },
  customer: { name: "Dave Morrison", address: "48 Essa Rd, Barrie, ON" },
  job: { title: "Basement excavation" },
  subtotal: 100, taxRate: 0.13, taxAmount: 13, total: 113, paid: 0,
  notes: "Thanks!\n[Sample data]",
};

(async () => {
  // A normal invoice is one page and valid.
  const one = await PDFDocument.load(await buildBrandedPdf({ ...base, lines: [{ description: "Excavator", quantity: 1, unit: "hours", rate: 100, amount: 100 }] }));
  assert.equal(one.getPageCount(), 1);

  // Many lines flow onto more pages instead of being cut off.
  const lines = Array.from({ length: 60 }, (_, i) => ({ description: `Line ${i + 1} with a fairly long description that wraps onto a second row`, quantity: 1, unit: "each", rate: 10, amount: 10 }));
  const many = await PDFDocument.load(await buildBrandedPdf({ ...base, lines, subtotal: 600, total: 678 }));
  assert.ok(many.getPageCount() >= 3, `expected 3+ pages, got ${many.getPageCount()}`);

  // Characters the PDF font can't draw (emoji) don't crash it; quotes are drawn as plain quotes.
  await buildBrandedPdf({ ...base, kind: "QUOTE", lines: [{ description: "Pool dig 🏊 “deep end”", quantity: 2, rate: 50, amount: 100 }] });

  assert.equal(cleanNotes("Thanks!\n[Sample data]"), "Thanks!");
  console.log("branded pdf checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
