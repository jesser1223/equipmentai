export type BillingLine = {
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
};

export type AttachmentInput = {
  id: string;
  name: string;
  rate: number;
  hours: number;
};

export type JobBillingInput = {
  equipmentName?: string;
  equipmentUnit?: string;
  equipmentRate?: number;
  actualHours?: number | null;
  attachments?: AttachmentInput[];
  /** Other machines used on the same job, billed at their own hourly rates. */
  extraMachines?: { name: string; unit?: string | null; rate: number; hours: number }[];
  /** Crew billed by the hour (people whose time isn't already in the machine rate). */
  labour?: { name: string; title?: string | null; rate: number; hours: number }[];
  fuelCost?: number | null;
  taxRate?: number;
};

export function calculateJobCharges(input: JobBillingInput) {
  const lines: BillingLine[] = [];
  const missing: string[] = [];

  const hours = input.actualHours ?? 0;
  const eqRate = input.equipmentRate ?? 0;
  if (hours > 0) {
    if (eqRate <= 0) {
      missing.push("equipment rate");
    } else {
      const amount = Math.round(hours * eqRate * 100) / 100;
      lines.push({
        description: `${input.equipmentName || "Equipment"}${input.equipmentUnit ? ` (${input.equipmentUnit})` : ""} – machine hours`,
        quantity: hours,
        unit: "hours",
        rate: eqRate,
        amount,
      });
    }
  }

  for (const m of input.extraMachines || []) {
    const h = m.hours || 0;
    if (h <= 0) continue;
    if (m.rate <= 0) {
      missing.push(`${m.name} rate`);
      continue;
    }
    lines.push({
      description: `${m.name}${m.unit ? ` (${m.unit})` : ""} – machine hours`,
      quantity: h,
      unit: "hours",
      rate: m.rate,
      amount: Math.round(h * m.rate * 100) / 100,
    });
  }

  for (const att of input.attachments || []) {
    const h = att.hours || 0;
    if (h <= 0) continue;
    if (att.rate <= 0) {
      missing.push(`${att.name} rate`);
      continue;
    }
    const amount = Math.round(h * att.rate * 100) / 100;
    lines.push({
      description: `${att.name} – attachment hours`,
      quantity: h,
      unit: "hours",
      rate: att.rate,
      amount,
    });
  }

  for (const l of input.labour || []) {
    if (!(l.hours > 0) || !(l.rate > 0)) continue;
    lines.push({
      description: `${l.name}${l.title ? ` (${l.title})` : ""} – labour`,
      quantity: l.hours,
      unit: "hours",
      rate: l.rate,
      amount: Math.round(l.hours * l.rate * 100) / 100,
    });
  }

  const fuel = input.fuelCost ?? 0;
  if (fuel > 0) {
    lines.push({
      description: "Fuel",
      quantity: 1,
      unit: "each",
      rate: fuel,
      amount: Math.round(fuel * 100) / 100,
    });
  }

  const subtotal = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const taxRate = input.taxRate ?? 0;
  const taxAmount = Math.round(subtotal * taxRate * 100) / 100;
  const total = Math.round((subtotal + taxAmount) * 100) / 100;

  return { lines, subtotal, taxRate, taxAmount, total, missing };
}
