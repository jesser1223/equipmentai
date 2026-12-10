import { PDFDocument, StandardFonts, rgb, degrees, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { downloadPhoto, photoStorageConfigured } from "./photo-storage";

/**
 * One clean, branded layout for customer-facing documents (invoices and quotes):
 * the company's logo and details, a clear "bill to", a tidy line table and an obvious amount due.
 */

export type DocLine = { description: string; quantity: number; unit?: string | null; rate: number; amount: number };
export type BrandedDoc = {
  kind: "INVOICE" | "QUOTE" | "RECEIPT";
  number: string;
  meta: [string, string][]; // e.g. [["Issued", "Dec 9, 2026"], ["Due", "Jan 8, 2027"]]
  org: { id?: string; name?: string | null; address?: string | null; phone?: string | null; email?: string | null; gstNumber?: string | null; logoUrl?: string | null; invoiceFooter?: string | null; paymentTerms?: string | null; currency?: string | null };
  customer: { name?: string | null; company?: string | null; email?: string | null; phone?: string | null; address?: string | null } | null;
  job?: { title?: string | null; location?: string | null; date?: string | null } | null;
  lines: DocLine[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  paid?: number;
  notes?: string | null;
  stamp?: "PAID" | null;
};

const INK = rgb(0.078, 0.086, 0.106); // #14161b
const SOFT = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.89, 0.9, 0.92);
const BAND = rgb(0.965, 0.969, 0.976);
const W = 612, H = 792, M = 48;

/** Notes without the internal sample-data marker. */
export function cleanNotes(s?: string | null) {
  return (s || "").replace(/\[Sample data\]/g, "").trim();
}

export function pdfDate(d: Date | string | null | undefined, tz = "America/Toronto") {
  if (!d) return "";
  try {
    return new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: tz });
  } catch {
    return new Date(d).toDateString();
  }
}

/** The company logo, when it was uploaded to our storage (external links aren't fetched from the server). */
export async function loadLogo(org: BrandedDoc["org"]): Promise<{ bytes: Uint8Array; type: "png" | "jpg" } | null> {
  if (!org?.id || !org.logoUrl || !org.logoUrl.includes(`/api/logo/${org.id}`) || !photoStorageConfigured()) return null;
  for (const type of ["png", "jpg"] as const) {
    try {
      return { bytes: new Uint8Array(await downloadPhoto(`${org.id}/logo.${type}`)), type };
    } catch {
      /* try the next type */
    }
  }
  return null;
}

export async function buildBrandedPdf(d: BrandedDoc, logo?: { bytes: Uint8Array; type: "png" | "jpg" } | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${d.kind === "INVOICE" ? "Invoice" : d.kind === "QUOTE" ? "Quote" : "Receipt"} ${d.number}`);
  if (d.org.name) pdf.setAuthor(d.org.name);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let image: PDFImage | null = null;
  if (logo) {
    try { image = logo.type === "png" ? await pdf.embedPng(logo.bytes) : await pdf.embedJpg(logo.bytes); } catch { image = null; }
  }

  const currency = d.org.currency || "CAD";
  const money = (n: number) => {
    try { return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(n || 0); } catch { return `$${(n || 0).toFixed(2)}`; }
  };
  // Helvetica can't draw every character; swap the few common ones and drop the rest.
  const safe = (s: unknown) => String(s ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E -ÿ–—•€]/g, "");
  const text = (page: PDFPage, s: unknown, x: number, y: number, size: number, f: PDFFont = font, color = INK) => page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (page: PDFPage, s: unknown, xRight: number, y: number, size: number, f: PDFFont = font, color = INK) => {
    const t = safe(s);
    page.drawText(t, { x: xRight - f.widthOfTextAtSize(t, size), y, size, font: f, color });
  };
  const wrap = (s: unknown, width: number, size: number, f: PDFFont = font) => {
    const out: string[] = [];
    for (const para of safe(s).split(/\n/)) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  };

  const pages: PDFPage[] = [];
  const newPage = () => { const p = pdf.addPage([W, H]); pages.push(p); return p; };
  let page = newPage();

  // ---- Header: logo or name on the left, document title and key dates on the right ----
  let y = H - M;
  let leftY = y;
  if (image) {
    const scale = Math.min(170 / image.width, 60 / image.height, 1);
    const w = image.width * scale, h = image.height * scale;
    page.drawImage(image, { x: M, y: y - h, width: w, height: h });
    leftY = y - h - 12;
    if (d.org.name) { text(page, d.org.name, M, leftY, 11, bold); leftY -= 14; }
  } else {
    text(page, d.org.name || "", M, y - 18, 20, bold);
    leftY = y - 36;
  }
  for (const l of [d.org.address, d.org.phone, d.org.email, d.org.gstNumber ? `GST/HST no. ${d.org.gstNumber}` : null]) {
    if (l) { text(page, l, M, leftY, 9, font, SOFT); leftY -= 12; }
  }

  right(page, d.kind, W - M, y - 22, 26, bold);
  let metaY = y - 44;
  for (const [k, v] of [[d.kind === "QUOTE" ? "Quote no." : d.kind === "RECEIPT" ? "Receipt no." : "Invoice no.", d.number] as [string, string], ...d.meta]) {
    right(page, v, W - M, metaY, 9.5, bold);
    right(page, k, W - M - 110, metaY, 9.5, font, SOFT);
    metaY -= 14;
  }

  y = Math.min(leftY, metaY) - 10;
  page.drawRectangle({ x: M, y, width: W - 2 * M, height: 1.5, color: INK });
  y -= 24;

  // ---- Bill to / Job ----
  const colW = (W - 2 * M) / 2;
  text(page, d.kind === "QUOTE" ? "PREPARED FOR" : "BILL TO", M, y, 8, bold, SOFT);
  if (d.job?.title) text(page, "JOB", M + colW, y, 8, bold, SOFT);
  let by = y - 15, jy = y - 15;
  if (d.customer?.name) { text(page, d.customer.name, M, by, 11, bold); by -= 14; }
  for (const l of [d.customer?.company, d.customer?.address, d.customer?.email, d.customer?.phone]) if (l) { for (const w of wrap(l, colW - 16, 9.5)) { text(page, w, M, by, 9.5); by -= 12.5; } }
  if (d.job?.title) {
    for (const w of wrap(d.job.title, colW, 11, bold)) { text(page, w, M + colW, jy, 11, bold); jy -= 14; }
    for (const l of [d.job.location, d.job.date]) if (l) { for (const w of wrap(l, colW, 9.5)) { text(page, w, M + colW, jy, 9.5); jy -= 12.5; } }
  }
  y = Math.min(by, jy) - 18;

  // ---- Line items ----
  const cols = { desc: M + 10, qty: W - M - 210, rate: W - M - 110, amount: W - M - 10 };
  const header = (p: PDFPage, at: number) => {
    p.drawRectangle({ x: M, y: at - 7, width: W - 2 * M, height: 22, color: INK });
    const white = rgb(1, 1, 1);
    text(p, "Description", cols.desc, at, 8.5, bold, white);
    right(p, "Qty", cols.qty, at, 8.5, bold, white);
    right(p, "Rate", cols.rate, at, 8.5, bold, white);
    right(p, "Amount", cols.amount, at, 8.5, bold, white);
    return at - 26;
  };
  y = header(page, y);
  d.lines.forEach((l, i) => {
    const descLines = wrap(l.description, cols.qty - cols.desc - 60, 9.5);
    const rowH = Math.max(1, descLines.length) * 12.5 + 10;
    if (y - rowH < 150) {
      page = newPage();
      y = header(page, H - M - 10);
    }
    if (i % 2 === 1) page.drawRectangle({ x: M, y: y - rowH + 13, width: W - 2 * M, height: rowH, color: BAND });
    descLines.forEach((t, k) => text(page, t, cols.desc, y - k * 12.5, 9.5));
    const unit = l.unit && l.unit !== "each" ? ` ${l.unit === "hours" ? "h" : l.unit}` : "";
    right(page, `${Number(l.quantity).toLocaleString("en-CA", { maximumFractionDigits: 2 })}${unit}`, cols.qty, y, 9.5);
    right(page, money(l.rate), cols.rate, y, 9.5);
    right(page, money(l.amount), cols.amount, y, 9.5, bold);
    y -= rowH;
  });
  page.drawRectangle({ x: M, y: y + 8, width: W - 2 * M, height: 0.75, color: LINE });

  // ---- Totals ----
  if (y < 200) { page = newPage(); y = H - M - 10; }
  const tx = W - M - 230;
  let ty = y - 14;
  const row = (label: string, value: string, strong = false) => {
    text(page, label, tx, ty, 9.5, strong ? bold : font, strong ? INK : SOFT);
    right(page, value, W - M - 10, ty, strong ? 11 : 9.5, strong ? bold : font);
    ty -= strong ? 18 : 15;
  };
  row("Subtotal", money(d.subtotal));
  row(`GST/HST (${Math.round((d.taxRate || 0) * 1000) / 10}%)`, money(d.taxAmount));
  row("Total", money(d.total), true);
  const due = Math.max(0, d.total - (d.paid || 0));
  if (d.kind === "INVOICE") {
    if (d.paid) row("Paid", `– ${money(d.paid)}`);
    ty -= 10;
    page.drawRectangle({ x: tx - 10, y: ty - 12, width: W - M - tx + 10, height: 30, color: INK });
    text(page, "Balance due", tx, ty, 10.5, bold, rgb(1, 1, 1));
    right(page, money(due), W - M - 10, ty, 13, bold, rgb(1, 1, 1));
    ty -= 30;
  }

  if (d.stamp === "PAID") {
    page.drawText("PAID", { x: M + 40, y: y - 70, size: 54, font: bold, color: rgb(0.02, 0.47, 0.34), opacity: 0.18, rotate: degrees(14) });
  }

  // ---- Terms, notes and footer ----
  let ny = Math.min(ty, y - 14) - 22;
  const block = (title: string, body?: string | null) => {
    const clean = cleanNotes(body);
    if (!clean) return;
    if (ny < 90) { page = newPage(); ny = H - M - 10; }
    text(page, title.toUpperCase(), M, ny, 8, bold, SOFT);
    ny -= 13;
    for (const w of wrap(clean, W - 2 * M - 240, 9.5)) { text(page, w, M, ny, 9.5); ny -= 12.5; }
    ny -= 10;
  };
  if (d.kind === "INVOICE") block("Payment terms", d.org.paymentTerms);
  block("Notes", d.notes);
  block("", d.org.invoiceFooter);

  pages.forEach((p, i) => {
    p.drawRectangle({ x: M, y: 46, width: W - 2 * M, height: 0.75, color: LINE });
    const left = [d.org.name, d.kind === "QUOTE" ? "Thank you for the opportunity." : "Thank you for your business."].filter(Boolean).join("  ·  ");
    p.drawText(safe(left), { x: M, y: 32, size: 8, font, color: SOFT });
    const pn = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pn, { x: W - M - font.widthOfTextAtSize(pn, 8), y: 32, size: 8, font, color: SOFT });
  });

  return pdf.save();
}
