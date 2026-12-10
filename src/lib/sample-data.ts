import type { Customer, Equipment, PrismaClient } from "@prisma/client";
import { localDayOf, todayIn, zonedTime, type LocalDay } from "./assistant-nlu";

/**
 * Realistic sample data for trying the app (and for demos): a small excavation outfit near Barrie, Ontario.
 * Every record carries SAMPLE_TAG in its notes, so "Remove sample data" deletes exactly these and nothing else.
 */
export const SAMPLE_TAG = "[Sample data]";

const MACHINES = [
  { name: "CAT 308 Excavator", category: "Excavator", make: "Caterpillar", model: "308 CR", year: 2021, unitNumber: "EX-308", hourlyRate: 145, dailyRate: 950, hourMeter: 2140, status: "Available", maintenanceIntervalHours: 250 },
  { name: "Kubota SVL75 Track Loader", category: "Skid steer", make: "Kubota", model: "SVL75-2", year: 2022, unitNumber: "SL-075", hourlyRate: 115, dailyRate: 720, hourMeter: 1680, status: "Available", maintenanceIntervalHours: 250 },
  { name: "Deere 310SL Backhoe", category: "Backhoe", make: "John Deere", model: "310SL", year: 2019, unitNumber: "BH-310", hourlyRate: 130, dailyRate: 850, hourMeter: 3410, status: "Available", maintenanceIntervalHours: 500 },
  { name: "Mack Granite Dump Truck", category: "Dump truck", make: "Mack", model: "Granite GR64F", year: 2020, unitNumber: "DT-064", hourlyRate: 125, dailyRate: 900, hourMeter: 5120, status: "Available", maintenanceIntervalHours: 500 },
  { name: "Bobcat E35 Mini Excavator", category: "Excavator", make: "Bobcat", model: "E35", year: 2023, unitNumber: "EX-035", hourlyRate: 105, dailyRate: 650, hourMeter: 940, status: "Maintenance", maintenanceIntervalHours: 250 },
];

const CUSTOMERS = [
  { name: "Dave Morrison", company: "Morrison Homes Ltd.", email: "dave@morrisonhomes.example", phone: "705-555-0142", address: "48 Essa Rd, Barrie, ON L4N 3K4" },
  { name: "Priya Shah", company: "Shah Landscaping", email: "priya@shahlandscaping.example", phone: "705-555-0187", address: "215 Bayview Dr, Barrie, ON L4N 4Y8" },
  { name: "Tom Beaulieu", company: "Beaulieu Farms", email: "tom@beaulieufarms.example", phone: "705-555-0119", address: "3320 Line 7 N, Oro-Medonte, ON L0L 2E0" },
  { name: "Karen Whitfield", company: null, email: "karen.whitfield@example.com", phone: "705-555-0164", address: "17 Lakeview Cres, Innisfil, ON L9S 2K1" },
  { name: "Marco Ricci", company: "Lakeshore Custom Pools", email: "marco@lakeshorepools.example", phone: "705-555-0133", address: "90 Atherley Rd, Orillia, ON L3V 1N4" },
  { name: "Ian Doyle", company: "Springwater Public Works", email: "idoyle@springwater.example", phone: "705-555-0170", address: "2231 Nursery Rd, Minesing, ON L9X 1A8" },
];

// [title, customer index, machine indexes, hours per machine, street address]
const WORK: [string, number, number[], number, string][] = [
  ["Basement excavation", 0, [0, 3], 9, "14 Ferndale Dr S, Barrie"],
  ["Pool dig", 4, [0, 3], 8, "62 Couchiching Point Rd, Orillia"],
  ["Drainage trench", 2, [2], 6, "3320 Line 7 N, Oro-Medonte"],
  ["Driveway regrade", 3, [1], 5, "17 Lakeview Cres, Innisfil"],
  ["Septic bed install", 2, [0, 1], 10, "3320 Line 7 N, Oro-Medonte"],
  ["Stump removal and cleanup", 1, [1], 4, "88 Livingstone St W, Barrie"],
  ["Foundation backfill", 0, [2, 1], 7, "22 Kell Ln, Barrie"],
  ["Gravel haul, 6 loads", 5, [3], 8, "2231 Nursery Rd, Minesing"],
  ["Culvert replacement", 5, [0, 3], 9, "Snow Valley Rd at Hwy 26, Springwater"],
  ["Sod prep and grading", 1, [1], 6, "140 Cundles Rd E, Barrie"],
  ["Retaining wall dig", 1, [4], 5, "9 Dunlop St E, Barrie"],
  ["Water line trench", 3, [2], 4, "17 Lakeview Cres, Innisfil"],
  ["Lot clearing", 0, [0, 1], 8, "Lot 12, Mapleview Dr W, Barrie"],
  ["Pond cleanout", 2, [0], 7, "3320 Line 7 N, Oro-Medonte"],
];

/** Small seeded random so the sample looks the same every time. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const addDays = (day: LocalDay, n: number) => localDayOf(new Date(Date.UTC(day.y, day.m - 1, day.d + n, 12)), "UTC");
const weekday = (day: LocalDay) => new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();
const workday = (day: LocalDay) => { let d = day; while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, 1); return d; };
const round2 = (n: number) => Math.round(n * 100) / 100;

export async function hasSampleData(prisma: PrismaClient, organizationId: string) {
  return (await prisma.customer.count({ where: { organizationId, notes: { contains: SAMPLE_TAG } } })) > 0;
}

export async function createSampleData(prisma: PrismaClient, organizationId: string, tz = "America/Toronto", now = new Date()) {
  if (await hasSampleData(prisma, organizationId)) return { created: false };
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { taxRate: true } });
  const taxRate = org?.taxRate ?? 0.13;
  const rand = rng(20261209);
  const today = todayIn(tz, now);
  const suffix = organizationId.slice(-6);
  const tag = (text?: string) => (text ? `${text}\n${SAMPLE_TAG}` : SAMPLE_TAG);

  const machines: Equipment[] = [];
  for (const m of MACHINES) {
    let unitNumber = m.unitNumber;
    if (await prisma.equipment.findFirst({ where: { organizationId, unitNumber } })) unitNumber = `${m.unitNumber}-S`;
    machines.push(await prisma.equipment.create({
      data: {
        ...m, unitNumber, organizationId, location: "Yard, 410 Huronia Rd, Barrie", latitude: 44.3601, longitude: -79.6649,
        lastMaintenanceDate: zonedTime(addDays(today, -40 - Math.round(rand() * 30)), null, tz),
        notes: tag(m.status === "Maintenance" ? "In the shop for a track tensioner." : undefined),
      },
    }));
  }
  const customers: Customer[] = [];
  for (const c of CUSTOMERS) customers.push(await prisma.customer.create({ data: { ...c, organizationId, notes: tag() } }));

  // Finished work: roughly four to six jobs a month for the last five months, busier in summer.
  let invoiceNo = 1001;
  let workIndex = 0;
  for (let back = 150; back >= 1; back -= 3 + Math.round(rand() * 4)) {
    const w = WORK[workIndex++ % WORK.length];
    const day = workday(addDays(today, -back));
    if (Date.UTC(day.y, day.m - 1, day.d) >= Date.UTC(today.y, today.m - 1, today.d)) break;
    const [title, ci, mis, baseHours, address] = w;
    const customer = customers[ci];
    const used = mis.map((i) => machines[i]);
    const hours = used.map(() => Math.max(2, Math.round((baseHours + (rand() * 4 - 2)) * 2) / 2));
    const start = zonedTime(day, "07:30", tz);
    const done = zonedTime(day, "16:00", tz);
    const job = await prisma.job.create({
      data: {
        title, organizationId, customerId: customer.id, status: "Completed", startDate: start, endDate: start, completedAt: done,
        location: address, equipmentId: used[0].id, quotedEquipmentRate: used[0].hourlyRate, actualHours: hours[0],
        machines: used.length > 1 ? { create: used.slice(1).map((m, i) => ({ equipmentId: m.id, rate: m.hourlyRate, hours: hours[i + 1] })) } : undefined,
        notes: tag(), completionNotes: "Site left clean.",
      },
    });
    const lines = used.map((m, i) => ({ description: `${m.name} (${m.unitNumber})`, quantity: hours[i], unit: "hours", rate: m.hourlyRate, amount: round2(hours[i] * m.hourlyRate) }));
    if (rand() < 0.4) lines.push({ description: "Mobilization (float in and out)", quantity: 1, unit: "each", rate: 175, amount: 175 });
    const subtotal = round2(lines.reduce((t, l) => t + l.amount, 0));
    const taxAmount = round2(subtotal * taxRate);
    const total = round2(subtotal + taxAmount);
    const issueDay = addDays(day, 1);
    const issueDate = zonedTime(issueDay, "09:00", tz);
    const dueDate = zonedTime(addDays(issueDay, 30), null, tz);
    const age = back;
    let status = "Issued";
    let amountPaid = 0;
    const payments: { amount: number; paidAt: Date; method: string }[] = [];
    if (age <= 3) status = "Draft";
    else if (age > 40 || (age > 12 && rand() < 0.5)) {
      status = "Paid";
      amountPaid = total;
      const payDay = addDays(issueDay, Math.min(age - 2, 8 + Math.round(rand() * 18)));
      payments.push({ amount: total, paidAt: zonedTime(payDay, "11:00", tz), method: rand() < 0.6 ? "e-Transfer" : "Cheque" });
    } else if (age > 33) status = "Overdue";
    else if (rand() < 0.2) {
      status = "Partially Paid";
      amountPaid = round2(total / 2);
      payments.push({ amount: amountPaid, paidAt: zonedTime(addDays(issueDay, 5), "11:00", tz), method: "e-Transfer" });
    }
    await prisma.invoice.create({
      data: {
        number: `SAMPLE-${invoiceNo++}`, status, organizationId, customerId: customer.id, jobId: job.id,
        issueDate, dueDate, subtotal, taxRate, taxAmount, total, amountPaid, notes: tag("Thank you for your business."),
        lines: { create: lines },
        payments: payments.length ? { create: payments.map((p) => ({ ...p, notes: SAMPLE_TAG })) } : undefined,
      },
    });
  }

  // Coming up: this week and next.
  const upcoming: [number, number, number[], string, string][] = [
    [0, 4, [0, 3], "Pool dig", "07:00"], [1, 1, [1], "Patio base prep", "08:00"], [2, 0, [0, 1], "Basement excavation", "07:30"],
    [3, 5, [3], "Gravel haul, 4 loads", "07:00"], [5, 2, [2], "Tile drain repair", "08:30"], [7, 3, [1], "Garden bed grading", "09:00"],
    [8, 0, [2, 3], "Foundation backfill", "07:30"], [10, 4, [0], "Pool dig", "07:00"],
  ];
  for (const [offset, ci, mis, title, time] of upcoming) {
    const day = workday(addDays(today, offset));
    const used = mis.map((i) => machines[i]);
    await prisma.job.create({
      data: {
        title, organizationId, customerId: customers[ci].id, status: offset === 0 ? "In Progress" : "Scheduled",
        startDate: zonedTime(day, time, tz), location: CUSTOMERS[ci].address, equipmentId: used[0].id, quotedEquipmentRate: used[0].hourlyRate,
        machines: used.length > 1 ? { create: used.slice(1).map((m) => ({ equipmentId: m.id, rate: m.hourlyRate })) } : undefined,
        notes: tag(),
      },
    });
  }

  // Two quotes waiting on an answer.
  const quotes: [number, string, number, number, string][] = [[1, "Front yard regrade and sod prep", 1, 12, "Sent"], [5, "Ditch cleanout, 600 m", 0, 16, "Draft"]];
  for (const [qi, [ci, jobName, mi, hours, status]] of quotes.entries()) {
    const m = machines[mi];
    const subtotal = round2(hours * m.hourlyRate);
    const taxAmount = round2(subtotal * taxRate);
    await prisma.quote.create({
      data: {
        number: `SQ-${suffix}-${qi + 1}`, status, jobName, organizationId, customerId: customers[ci].id, location: CUSTOMERS[ci].address,
        proposedDate: zonedTime(workday(addDays(today, 14 + qi * 5)), null, tz), subtotal, taxRate, taxAmount, total: round2(subtotal + taxAmount),
        sentAt: status === "Sent" ? zonedTime(addDays(today, -2), "10:00", tz) : null, notes: tag(),
        lines: { create: [{ description: `${m.name} (${m.unitNumber})`, quantity: hours, unit: "hours", rate: m.hourlyRate, amount: subtotal, equipmentId: m.id, lineType: "equipment" }] },
      },
    });
  }
  return { created: true };
}

/** Deletes only records marked with SAMPLE_TAG. Real customers, machines and invoices are never touched. */
export async function removeSampleData(prisma: PrismaClient, organizationId: string) {
  const tagged = { organizationId, notes: { contains: SAMPLE_TAG } };
  await prisma.invoice.deleteMany({ where: tagged });
  await prisma.job.deleteMany({ where: { ...tagged, invoice: null } });
  await prisma.quote.deleteMany({ where: { ...tagged, job: null } });
  await prisma.customer.deleteMany({ where: { ...tagged, jobs: { none: {} }, quotes: { none: {} }, invoices: { none: {} } } });
  await prisma.equipment.deleteMany({ where: { ...tagged, jobs: { none: {} }, quoteLines: { none: {} } } });
  return { removed: true };
}
