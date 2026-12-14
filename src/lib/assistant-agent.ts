// The built-in assistant. It understands ordinary requests, works only from the
// company's own records and saved rates, and never changes anything until the
// user confirms a preview card. No outside AI service is used.
import { prisma } from "@/lib/prisma";
import { detectIntent, normalize } from "@/lib/assistant";
import { classifyQuick, fallbackReply, isQuestion, quickAnswer } from "@/lib/assistant-answers";
import {
  Candidate, LocalDay, Mention, extractClock, extractDay, extractEmail, extractBareNumber, extractHourValues, extractPhone,
  findMentions, formatClock, formatDay, formatMoney, localDayOf, mentionedName, newCustomerName, pickMention, readItems, todayIn, zonedTime,
} from "@/lib/assistant-nlu";
import { calculateJobCharges } from "@/lib/job-billing";
import { crewOf, jobCrewInclude, labourCharges } from "@/lib/crew";
import { readEmployee } from "@/lib/employees";
import { employeeQuestion, mergeEmployee, readEmployeeText, type EmployeeDraft } from "@/lib/employee-nlu";
import { invoiceTotals } from "@/lib/invoice-calc";
import { computeServiceStatus } from "@/lib/maintenance";
import { allocateInvoiceNumber, allocateQuoteNumber } from "@/lib/numbering";
import { extraMachineCharges, machinesOf, meterAdditions, rateFor } from "@/lib/job-machines";

// ---------- types shared with the chat screen ----------

export type CardLine = { description: string; quantity: number; unit: string; rate: number; amount: number };
export type Card = {
  actionId: string;
  title: string;
  rows: { label: string; value: string }[];
  lines?: CardLine[];
  totals?: { subtotal: number; taxLabel: string; tax: number; total: number };
  note?: string;
  currency: string;
};
export type Option = { label: string; message?: string; choice?: { field: string; id: string } };
export type LinkOut = { label: string; href: string };
export type AgentReply = { reply: string; card?: Card; options?: Option[]; links?: LinkOut[]; ok?: boolean };

type Draft = {
  intent: string;
  customerId?: string;
  equipmentId?: string;
  /** Extra machines on a job being booked, beyond the main one in equipmentId. */
  extraMachineIds?: string[];
  noMachine?: boolean;
  attachmentId?: string;
  jobId?: string;
  quoteId?: string;
  hours?: number;
  attachmentHours?: number;
  noAttachment?: boolean;
  items?: { kind: "machine" | "attachment"; id: string; hours?: number }[];
  pendingHours?: number;
  day?: LocalDay;
  time?: string;
  newCustomer?: { name: string; email?: string | null; phone?: string | null };
  newEmployee?: EmployeeDraft;
  awaiting?: string;
};

export type AgentContext = {
  draft?: Draft;
  pendingActionId?: string;
  parked?: Draft;
};

type Env = { orgId: string; userId: string; conversationId: string; tz: string; now?: Date };

const WRITE_INTENTS = new Set(["create_customer", "create_employee", "create_job", "reschedule_job", "create_quote", "convert_quote", "complete_job", "create_invoice"]);
const ACTION_TTL_MS = 30 * 60 * 1000;
const OPEN_JOB = { notIn: ["Completed", "Cancelled"] };
const READ_INTENTS = new Set(["briefing", "outstanding", "maintenance", "availability", "rates", "find_customer", "find_job", "find_equipment"]);

const CONFIRM_RE = /^(yes|y|yep|yeah|yup|confirm|confirmed|ok|okay|go ahead|do it|save|save it|sounds good|correct|that's right|thats right|looks good|perfect)[.! ]*$/;
const CANCEL_RE = /^(no|n|nope|cancel|stop|never ?mind|forget it|don't|dont)[.! ]*$/;

// ---------- loading the company's records ----------

async function loadRecords(orgId: string) {
  const [org, customers, equipment, attachments] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true, taxRate: true, name: true } }),
    prisma.customer.findMany({ where: { organizationId: orgId, archivedAt: null }, select: { id: true, name: true, company: true }, orderBy: { name: "asc" }, take: 500 }),
    prisma.equipment.findMany({
      where: { organizationId: orgId },
      select: { id: true, name: true, unitNumber: true, category: true, make: true, model: true, hourlyRate: true, dailyRate: true, status: true, hourMeter: true },
      orderBy: { name: "asc" },
      take: 200,
    }),
    prisma.attachment.findMany({ where: { organizationId: orgId }, select: { id: true, name: true, rate: true, billingMethod: true, equipmentId: true }, take: 500 }),
  ]);
  const customerCands: Candidate[] = customers.map((c) => ({ id: c.id, label: c.name, aliases: [c.name, c.company || ""] }));
  const equipmentCands: Candidate[] = equipment.map((e) => ({
    id: e.id,
    label: equipmentLabel(e),
    aliases: [e.name, e.unitNumber, e.category, e.make || "", e.model || "", `${e.make || ""} ${e.model || ""}`.trim(), `${e.name} ${e.unitNumber}`],
  }));
  const attachmentCands: Candidate[] = attachments.map((x) => ({ id: x.id, label: x.name, aliases: [x.name] }));
  return { org, currency: org?.currency || "CAD", taxRate: org?.taxRate || 0, customers, equipment, attachments, customerCands, equipmentCands, attachmentCands };
}
type Records = Awaited<ReturnType<typeof loadRecords>>;

const DRAFT_NAMES: Record<string, string> = {
  create_job: "booking a job", reschedule_job: "moving a job", create_quote: "a quote", convert_quote: "turning a quote into a job",
  complete_job: "finishing a job", create_invoice: "an invoice", create_customer: "adding a customer", create_employee: "adding an employee",
};

const hoursText = (n: number) => `${n} hour${n === 1 ? "" : "s"}`;

function equipmentLabel(e: { name: string; unitNumber?: string | null }) {
  return e.unitNumber && !e.name.toLowerCase().includes(e.unitNumber.toLowerCase()) ? `${e.name} (${e.unitNumber})` : e.name;
}

// ---------- main entry ----------

export async function handleMessage(env: Env, context: AgentContext, message: string, choice?: { field: string; id: string }): Promise<{ result: AgentReply; context: AgentContext }> {
  const recs = await loadRecords(env.orgId);
  const text = normalize(message);
  let ctx: AgentContext = { ...context };

  // A tap on one of the option buttons fills in the field the assistant asked about.
  if (choice) {
    if (!ctx.draft) return { result: { reply: "That choice is no longer active. Tell me again what you'd like to do." }, context: ctx };
    const draft = { ...ctx.draft };
    if (choice.field === "machine" && choice.id === "none") draft.noMachine = true;
    else if (ITEM_INTENTS.has(draft.intent) && (choice.field === "machine" || choice.field === "attachment")) {
      const items = [...(draft.items || [])];
      if (!items.some((i) => i.id === choice.id)) items.push({ kind: choice.field === "attachment" ? "attachment" : "machine", id: choice.id });
      draft.items = items;
    } else if (choice.field === "hoursFor") {
      draft.items = (draft.items || []).map((i) => (i.id === choice.id && draft.pendingHours != null ? { ...i, hours: draft.pendingHours } : i));
      draft.pendingHours = undefined;
    } else if (["customer", "equipment", "job", "quote", "attachment", "machine"].includes(choice.field)) {
      const key = ({ customer: "customerId", equipment: "equipmentId", machine: "equipmentId", job: "jobId", quote: "quoteId", attachment: "attachmentId" } as const)[choice.field as "customer"];
      draft[key] = choice.id;
    } else if (choice.field === "day") {
      const day = extractDay(choice.id, env.tz, env.now);
      if (day) draft.day = day;
    }
    draft.awaiting = undefined;
    return plan(env, recs, ctx, draft);
  }

  if (CONFIRM_RE.test(text)) {
    if (!ctx.pendingActionId) return { result: { reply: "There's nothing waiting for confirmation right now." }, context: ctx };
    return confirmAction(env, ctx, ctx.pendingActionId);
  }
  if (CANCEL_RE.test(text)) {
    if (ctx.pendingActionId) await cancelAction(env.orgId, ctx.pendingActionId);
    const had = ctx.pendingActionId || ctx.draft;
    ctx = { parked: undefined };
    return { result: { reply: had ? "Cancelled. Nothing was saved." : "Okay." }, context: ctx };
  }

  // Everyday questions and small talk ("hi", "jobs this week", "who owes me?", "John's number"): answer right away,
  // and keep any half-finished request so the user can pick it back up.
  const quick = classifyQuick(message, { hasDraft: !!(ctx.draft || ctx.pendingActionId) });
  if (quick) {
    const answer = await quickAnswer(quick, env, recs, message);
    const waiting = ctx.pendingActionId
      ? "\n\n(Your preview above is still waiting. Say \"yes\" to save it or \"cancel\" to drop it.)"
      : ctx.draft?.awaiting ? `\n\n(We were in the middle of ${DRAFT_NAMES[ctx.draft.intent] || "a request"}. Answer my last question whenever you're ready, or say "cancel".)` : "";
    return { result: { ...answer, reply: answer.reply + waiting }, context: ctx };
  }

  // A plain question ("is the digger free Thursday?", "do I have anything Friday?") is answered, never turned into a
  // booking, and doesn't disturb a request that's in progress.
  if (isQuestion(message)) {
    const asked = detectIntent(message, {});
    const readIntent = READ_INTENTS.has(asked) ? asked : asked === "create_job" || asked === "reschedule_job" ? "briefing" : null;
    if (readIntent) {
      const answer = await answerQuestion(env, recs, readIntent, message);
      const waiting = ctx.pendingActionId
        ? "\n\n(Your preview above is still waiting. Say \"yes\" to save it or \"cancel\" to drop it.)"
        : ctx.draft?.awaiting ? `\n\n(Back to ${DRAFT_NAMES[ctx.draft.intent] || "your request"} whenever you're ready: just answer my last question.)` : "";
      return { result: { ...answer, reply: answer.reply + waiting }, context: ctx };
    }
  }

  const current = ctx.draft;
  let intent = detectIntent(message, current ? { awaiting: current.awaiting || (ctx.pendingActionId ? "change" : undefined), draft: { intent: current.intent } } : {});
  // A short answer to a question ("the Smith job", "the excavator") continues the current request.
  if (current?.awaiting && intent !== current.intent && text.split(" ").length <= 5
    && !/\b(book|schedule|quote|estimate|invoice|bill|finish|complete|add|new|move|reschedule|convert|show|list|who|what|which|how)\b/.test(text)) {
    intent = current.intent;
  }
  if (intent === "confirm") return ctx.pendingActionId ? confirmAction(env, ctx, ctx.pendingActionId) : { result: { reply: "There's nothing waiting for confirmation right now." }, context: ctx };
  if (intent === "cancel") {
    if (ctx.pendingActionId) await cancelAction(env.orgId, ctx.pendingActionId);
    return { result: { reply: "Cancelled. Nothing was saved." }, context: {} };
  }

  if (intent === "help") return { result: helpReply(), context: ctx };
  if (intent === "unknown") {
    // A short answer to a question we asked (e.g. "8" or "Smith") is handled by the draft.
    if (current) return plan(env, recs, ctx, absorb(env, recs, { ...current }, message, true));
    return { result: unknownReply(), context: ctx };
  }

  if (["add_equipment", "add_attachment", "schedule_maintenance"].includes(intent)) {
    const where = intent === "schedule_maintenance" ? { label: "Open Maintenance", href: "/maintenance" } : { label: "Open Equipment", href: "/equipment" };
    return {
      result: {
        reply: intent === "schedule_maintenance"
          ? "Service records need a few details (date, work done, costs), so please add them on the Maintenance page. I can tell you which machines are due: ask \"which equipment needs service?\""
          : "Machines and attachments need a unit number and rates, so please add them on the Equipment page. Once they're saved I'll use their rates for jobs and quotes.",
        links: [where],
      },
      context: ctx,
    };
  }

  if (!WRITE_INTENTS.has(intent)) {
    const result = await answerQuestion(env, recs, intent, message);
    return { result, context: ctx };
  }

  // A write request: continue the current draft if it's the same kind of request, otherwise start fresh.
  const continuing = current && current.intent === intent;
  if (!continuing && ctx.pendingActionId) {
    await cancelAction(env.orgId, ctx.pendingActionId);
    ctx = { ...ctx, pendingActionId: undefined };
  }
  const base: Draft = continuing ? { ...current! } : { intent };
  return plan(env, recs, ctx, absorb(env, recs, base, message, !!continuing));
}

// ---------- reading a message into the draft ----------

function absorb(env: Env, recs: Records, draft: Draft, message: string, isFollowUp: boolean): Draft {
  const d = { ...draft };
  const awaiting = draft.awaiting;
  const text = normalize(message);

  const customer = pickMention(findMentions(message, recs.customerCands));
  if (customer.match) d.customerId = customer.match.id;
  else if (customer.ambiguous && !d.customerId) (d as any)._ambiguousCustomers = customer.ambiguous;

  const equipment = pickMention(findMentions(message, recs.equipmentCands));
  if (equipment.match) { d.equipmentId = equipment.match.id; d.noMachine = false; }
  else if (equipment.ambiguous) (d as any)._ambiguousEquipment = equipment.ambiguous;
  if (/\b(no machine|without (a )?machine|none|not sure yet|unassigned)\b/.test(text) && awaiting === "machine") d.noMachine = true;

  const unknownMachine = message.match(/\b(?:with|using)\s+(?:the|my|our|a)?\s*([A-Za-z0-9][\w\- ]{1,30})/i);
  if (unknownMachine && !equipment.match && !equipment.ambiguous && !/\b(customer|client)\b/i.test(unknownMachine[1])) {
    (d as any)._unknownMachine = unknownMachine[1].replace(/\s+(for|on|at|tomorrow|today|next|this)\b.*$/i, "").trim();
  }

  if (d.intent === "create_job") absorbJobMachines(recs, d, message, draft);
  if (ITEM_INTENTS.has(d.intent)) {
    absorbItems(recs, d, message, awaiting);
  } else {
    const hours = extractHourValues(message);
    if (!hours.length && awaiting === "hours") {
      const bare = extractBareNumber(message);
      if (bare != null) hours.push(bare);
    }
    if (hours[0] != null) d.hours = hours[0];
  }

  const day = extractDay(message, env.tz, env.now);
  if (day) d.day = day;
  const time = extractClock(message, { bareNumber: awaiting === "time" });
  if (time) d.time = time;

  if (d.intent === "create_customer") {
    const name = newCustomerName(message) || (awaiting === "customerName" ? message.trim().replace(/[.!]+$/, "") : null);
    if (name) d.newCustomer = { name, email: extractEmail(message), phone: extractPhone(message) };
    else if (d.newCustomer) {
      d.newCustomer = { ...d.newCustomer, email: extractEmail(message) || d.newCustomer.email, phone: extractPhone(message) || d.newCustomer.phone };
    }
  }

  if (d.intent === "create_employee") d.newEmployee = mergeEmployee(d.newEmployee, readEmployeeText(message, awaiting));

  if (!customer.match && !customer.ambiguous && !d.customerId && d.intent !== "create_customer" && d.intent !== "create_employee") {
    const typed = mentionedName(message) || (awaiting === "customer" && isFollowUp ? message.trim().replace(/[.!?]+$/, "") : null);
    if (typed) (d as any)._unknownCustomer = typed;
  }
  (d as any)._message = message;
  d.awaiting = undefined;
  return d;
}

// Quotes and finished jobs can list several machines and attachments, each with its own hours.
const ITEM_INTENTS = new Set(["create_quote", "complete_job"]);

function absorbItems(recs: Records, d: Draft, message: string, awaiting: string | undefined) {
  const r = readItems(message, recs.equipmentCands, recs.attachmentCands);
  let items = (d.items || []).map((i) => ({ ...i }));
  if (r.removeAllAttachments) items = items.filter((i) => i.kind !== "attachment");
  const touched: string[] = [];
  for (const e of r.entries) {
    const idx = items.findIndex((i) => i.id === e.id);
    if (e.remove) {
      if (idx >= 0) items.splice(idx, 1);
      continue;
    }
    if (idx >= 0) {
      if (e.hours != null) items[idx].hours = e.hours;
    } else items.push({ kind: e.kind, id: e.id, hours: e.hours });
    touched.push(e.id);
  }
  if (r.ambiguous && !r.entries.length) (d as any)._ambiguousItems = r.ambiguous;
  if (r.entries.length) delete (d as any)._unknownMachine;

  const loose = [...r.loose];
  const focus = awaiting?.startsWith("itemHours:") ? awaiting.slice("itemHours:".length) : null;
  if (!loose.length && !r.entries.length && (focus || awaiting === "hours" || awaiting === "hoursFor")) {
    const bare = extractBareNumber(message);
    if (bare != null) loose.push(bare);
  }
  if (d.intent === "complete_job") {
    if (r.zeroMachine || (r.only && r.entries.length && r.entries.every((e) => e.kind === "attachment"))) d.hours = 0;
    if (awaiting === "hours" && loose.length) d.hours = loose.shift();
  }
  if (focus && loose.length) {
    const it = items.find((i) => i.id === focus);
    if (it) it.hours = loose.shift();
  }
  // Hours given without a name go to items still missing hours, the ones named in this message first.
  const order = [...items.filter((i) => touched.includes(i.id)), ...items.filter((i) => !touched.includes(i.id))];
  for (const it of order) {
    if (!loose.length) break;
    if (it.hours == null) it.hours = loose.shift();
  }
  if (loose.length) {
    if (d.intent === "complete_job" && d.hours == null) d.hours = loose.shift();
    else if (items.length === 1 && d.intent === "create_quote") items[0].hours = loose.shift(); // "make it 6 hours"
    else if (items.length > 1) d.pendingHours = loose.shift();
  }
  d.items = items.length ? items : undefined;
}

/** "with the excavator and the skid steer": every machine named for a booking. The first is the main machine. */
function absorbJobMachines(recs: Records, d: Draft, message: string, before: Draft) {
  const r = readItems(message, recs.equipmentCands, []);
  const named = r.entries.filter((e) => e.kind === "machine");
  if (!named.length) return;
  let ids = [before.equipmentId, ...(before.extraMachineIds || [])].filter(Boolean) as string[];
  for (const e of named) {
    if (e.remove) ids = ids.filter((id) => id !== e.id);
    else if (!ids.includes(e.id)) ids.push(e.id);
  }
  // A fresh "with the X" on the first message names the machines outright.
  if (!named.some((e) => e.remove) && !before.equipmentId) ids = named.map((e) => e.id).filter((id, i, a) => a.indexOf(id) === i);
  d.equipmentId = ids[0];
  d.extraMachineIds = ids.slice(1);
  if (ids.length) { d.noMachine = false; delete (d as any)._ambiguousEquipment; delete (d as any)._unknownMachine; }
}

function itemName(recs: Records, it: { kind: string; id: string }) {
  if (it.kind === "machine") {
    const e = recs.equipment.find((x) => x.id === it.id);
    return e ? e.name : "that machine";
  }
  return recs.attachments.find((x) => x.id === it.id)?.name || "that attachment";
}

function itemOptions(recs: Records, list?: { kind: string; id: string; label?: string }[]): Option[] {
  if (list) return list.map((x) => ({ label: x.label || itemName(recs, x), choice: { field: x.kind === "attachment" ? "attachment" : "machine", id: x.id } }));
  return [
    ...recs.equipment.slice(0, 8).map((e) => ({ label: equipmentLabel(e), choice: { field: "machine", id: e.id } })),
    ...recs.attachments.slice(0, 6).map((a) => ({ label: `${a.name} (attachment)`, choice: { field: "attachment", id: a.id } })),
  ];
}

// ---------- deciding the next step ----------

async function plan(env: Env, recs: Records, ctx: AgentContext, draft: Draft): Promise<{ result: AgentReply; context: AgentContext }> {
  const ask = (field: string, reply: string, options?: Option[]) => {
    const clean = stripScratch({ ...draft, awaiting: field });
    return { result: { reply, options }, context: { ...ctx, draft: clean, pendingActionId: ctx.pendingActionId } };
  };
  const scratch = draft as any;

  switch (draft.intent) {
    case "create_customer": {
      if (!draft.newCustomer?.name) return ask("customerName", "What's the new customer's name?");
      const existing = recs.customers.find((c) => normalize(c.name) === normalize(draft.newCustomer!.name));
      if (existing) {
        return { result: { reply: `You already have a customer called ${existing.name}, so I didn't add a duplicate.`, links: [{ label: "Open Customers", href: "/customers" }] }, context: { ...ctx, draft: undefined } };
      }
      const rows = [{ label: "Name", value: draft.newCustomer.name }];
      if (draft.newCustomer.email) rows.push({ label: "Email", value: draft.newCustomer.email });
      if (draft.newCustomer.phone) rows.push({ label: "Phone", value: draft.newCustomer.phone });
      return propose(env, recs, ctx, draft, "create_customer", { customer: draft.newCustomer }, {
        title: "Add customer", rows,
        note: ctx.parked ? "After this I'll carry on with your earlier request." : "You can add an address and notes on the Customers page.",
      });
    }

    case "create_employee": {
      const e = draft.newEmployee || {};
      const q = employeeQuestion(e);
      if (q) return ask(q.field, q.text);
      const checked = readEmployee({ name: e.name, title: e.title, email: e.email, phone: e.phone, chargeRate: e.included ? (e.chargeRate ?? 0) : e.chargeRate, wage: e.wage, includedByDefault: !!e.included });
      if (!checked.ok) return { result: { reply: `${checked.error} Tell me again, or add them on the Employees page.`, links: [{ label: "Open Employees", href: "/employees" }] }, context: { ...ctx, draft: stripScratch({ ...draft, awaiting: undefined }) } };
      const emp = checked.data;
      const dupe = await prisma.employee.findFirst({ where: { organizationId: env.orgId, active: true, name: { equals: emp.name, mode: "insensitive" } }, select: { name: true } });
      if (dupe) return { result: { reply: `You already have an employee called ${dupe.name}, so I didn't add a duplicate.`, links: [{ label: "Open Employees", href: "/employees" }] }, context: { ...ctx, draft: undefined } };
      const money = (n: number) => `${formatMoney(n, recs.currency)}/h`;
      const rows = [{ label: "Name", value: emp.name }];
      if (emp.title) rows.push({ label: "Job title", value: emp.title });
      rows.push({ label: "Charge rate", value: emp.includedByDefault && !emp.chargeRate ? "Not billed (in the machine rate)" : `${money(emp.chargeRate)} billed to customers` });
      rows.push({ label: "Wage", value: `${money(emp.wage)} (what you pay them)` });
      if (emp.includedByDefault) rows.push({ label: "On jobs", value: "Usually included in the machine rate" });
      if (emp.email) rows.push({ label: "Email", value: emp.email });
      if (emp.phone) rows.push({ label: "Phone", value: emp.phone });
      return propose(env, recs, ctx, draft, "create_employee", { employee: emp }, {
        title: "Add employee", rows,
        note: emp.email
          ? "After saving, you can invite them to the crew app from the Employees page."
          : "Add their email on the Employees page later if you want them on the crew app.",
      });
    }

    case "create_job": {
      const c = needCustomer(recs, draft, scratch);
      if (c) return c.kind === "ask" ? ask("customer", c.reply, c.options) : parkForNewCustomer(ctx, draft, c);
      const machine = needMachine(recs, draft, scratch, true);
      if (machine) return ask("machine", machine.reply, machine.options);
      if (!draft.day) return ask("day", "What day is the job?", dayOptions());
      const customer = recs.customers.find((x) => x.id === draft.customerId)!;
      const machines = [draft.equipmentId, ...(draft.extraMachineIds || [])]
        .map((id) => recs.equipment.find((x) => x.id === id))
        .filter(Boolean) as Records["equipment"];
      const start = zonedTime(draft.day, draft.time || null, env.tz);
      const label = (eq: Records["equipment"][number]) => `${equipmentLabel(eq)}${eq.hourlyRate ? ` · ${formatMoney(eq.hourlyRate, recs.currency)}/h` : " · no hourly rate saved"}`;
      const rows = [
        { label: "Customer", value: customer.name },
        ...(machines.length
          ? machines.map((eq, i) => ({ label: machines.length > 1 ? (i === 0 ? "Main machine" : `Machine ${i + 1}`) : "Machine", value: label(eq) }))
          : [{ label: "Machine", value: "Not assigned yet" }]),
        { label: "Date", value: formatDay(draft.day) },
        { label: "Start time", value: draft.time ? formatClock(draft.time) : "Not set" },
      ];
      let note = "Status will be Scheduled. Nothing is sent to the customer.";
      if (machines.length) {
        const ids = machines.map((m) => m.id);
        const clash = await prisma.job.findFirst({
          where: {
            organizationId: env.orgId, status: OPEN_JOB,
            startDate: { gte: zonedTime(draft.day, "00:00", env.tz), lt: zonedTime(draft.day, "23:59", env.tz) },
            OR: [{ equipmentId: { in: ids } }, { machines: { some: { equipmentId: { in: ids } } } }],
          },
          include: { customer: { select: { name: true } }, machines: { select: { equipmentId: true } } },
        });
        const warnings: string[] = [];
        if (clash) {
          const busy = machines.filter((m) => m.id === clash.equipmentId || clash.machines.some((x) => x.equipmentId === m.id)).map((m) => m.name);
          warnings.push(`${busy.join(" and ")} ${busy.length > 1 ? "are" : "is"} already booked that day for "${clash.title}" (${clash.customer.name}).`);
        }
        const away = machines.filter((m) => m.status === "Maintenance" || m.status === "Inactive");
        if (away.length) warnings.push(`${away.map((m) => `${m.name} is marked ${m.status === "Maintenance" ? "in maintenance" : "inactive"}`).join(", ")} on the Equipment page.`);
        const unpriced = machines.filter((m) => !m.hourlyRate).map((m) => m.name);
        if (unpriced.length) warnings.push(`${unpriced.join(" and ")} ${unpriced.length > 1 ? "have" : "has"} no hourly rate saved, so this job can't be invoiced until you add one on the Equipment page.`);
        if (warnings.length) note = `Heads up: ${warnings.join(" ")}`;
      }
      const names = machines.map((m) => m.name);
      return propose(env, recs, ctx, draft, "create_job", {
        customerId: customer.id, equipmentIds: machines.map((m) => m.id), startDate: start.toISOString(), timeSet: !!draft.time,
        title: names.length ? `${names.join(" & ")} job` : `Job for ${customer.name}`,
        rates: machines.map((m) => m.hourlyRate || null),
      }, { title: "Schedule job", rows, note: machines.length > 1 && note.startsWith("Status") ? `${note} To change the machines, say "add the skid steer" or "remove the excavator".` : note });
    }

    case "reschedule_job": {
      const j = await needJob(env, recs, draft, scratch, "open");
      if (j) return j.kind === "ask" ? ask("job", j.reply, j.options) : { result: { reply: j.reply, links: j.links, options: j.options }, context: { ...ctx, draft: undefined } };
      if (!draft.day) return ask("day", "What's the new date?", dayOptions());
      const job = await prisma.job.findFirst({ where: { id: draft.jobId, organizationId: env.orgId }, include: { customer: true } });
      if (!job) return { result: { reply: "I couldn't find that job any more." }, context: { ...ctx, draft: undefined } };
      const keepTime = job.startDate ? clockOf(job.startDate, env.tz) : null;
      const time = draft.time || keepTime;
      const start = zonedTime(draft.day, time, env.tz);
      return propose(env, recs, ctx, draft, "reschedule_job", { jobId: job.id, startDate: start.toISOString() }, {
        title: "Reschedule job",
        rows: [
          { label: "Job", value: job.title },
          { label: "Customer", value: job.customer.name },
          { label: "From", value: job.startDate ? describeInstant(job.startDate, env.tz) : "No date" },
          { label: "To", value: `${formatDay(draft.day)}${time && time !== "00:00" ? ` at ${formatClock(time)}` : ""}` },
        ],
      });
    }

    case "create_quote": {
      const c = needCustomer(recs, draft, scratch);
      if (c) return c.kind === "ask" ? ask("customer", c.reply, c.options) : parkForNewCustomer(ctx, draft, c);
      if (scratch._ambiguousItems) return ask("machine", "Which one do you mean?", itemOptions(recs, scratch._ambiguousItems));
      if (draft.pendingHours != null && (draft.items?.length || 0) > 1) {
        return ask("hoursFor", `Which one is the ${hoursText(draft.pendingHours)} for?`, draft.items!.map((i) => ({ label: itemName(recs, i), choice: { field: "hoursFor", id: i.id } })));
      }
      if (!draft.items?.length) {
        if (!recs.equipment.length && !recs.attachments.length) {
          return { result: { reply: "You don't have any machines saved yet. Add one on the Equipment page with its hourly rate, then I can quote it.", links: [{ label: "Open Equipment", href: "/equipment" }] }, context: { ...ctx, draft: stripScratch(draft) } };
        }
        if (recs.equipment.length === 1 && !recs.attachments.length && !scratch._unknownMachine) draft.items = [{ kind: "machine", id: recs.equipment[0].id }];
        else {
          const intro = scratch._unknownMachine ? `I couldn't find a machine called "${scratch._unknownMachine}". ` : "";
          return ask("machine", `${intro}What should I quote? Pick a machine or attachment, or tell me something like "6 hours on the excavator and 2 hours of the mulcher".`, itemOptions(recs));
        }
      }
      const lines: (CardLine & Record<string, unknown>)[] = [];
      const names: string[] = [];
      for (const it of draft.items!) {
        if (it.kind === "machine") {
          const eq = recs.equipment.find((x) => x.id === it.id);
          if (!eq) return { result: { reply: "One of those machines no longer exists. Tell me again what to quote." }, context: { ...ctx, draft: stripScratch({ ...draft, items: draft.items!.filter((i) => i.id !== it.id) }) } };
          if (!eq.hourlyRate) {
            return { result: { reply: `${eq.name} has no hourly rate saved, so I can't price it. Add the rate on the Equipment page, or say "remove the ${eq.name}" to quote without it.`, links: [{ label: "Open Equipment", href: "/equipment" }] }, context: { ...ctx, draft: stripScratch(draft) } };
          }
          if (it.hours == null) return ask(`itemHours:${it.id}`, `How many hours of ${eq.name} work should I quote?`);
          names.push(eq.name);
          lines.push({
            description: `${eq.name}${eq.unitNumber ? ` (${eq.unitNumber})` : ""} – ${hoursText(it.hours)}`,
            quantity: it.hours, unit: "hours", rate: eq.hourlyRate, amount: round2(it.hours * eq.hourlyRate),
            equipmentId: eq.id, lineType: "equipment", billingMethod: "hourly",
          });
        } else {
          const att = recs.attachments.find((x) => x.id === it.id);
          if (!att) return { result: { reply: "One of those attachments no longer exists. Tell me again what to quote." }, context: { ...ctx, draft: stripScratch({ ...draft, items: draft.items!.filter((i) => i.id !== it.id) }) } };
          if (!att.rate) {
            return { result: { reply: `The ${att.name} has no rate saved. Add it on the Equipment page, or say "remove the ${att.name}" to quote without it.`, links: [{ label: "Open Equipment", href: "/equipment" }] }, context: { ...ctx, draft: stripScratch(draft) } };
          }
          if (it.hours == null) return ask(`itemHours:${it.id}`, `How many hours of the ${att.name}?`);
          names.push(att.name);
          lines.push({
            description: `${att.name} – ${hoursText(it.hours)}`, quantity: it.hours, unit: "hours", rate: att.rate,
            amount: round2(it.hours * att.rate), attachmentId: att.id, lineType: "attachment", billingMethod: att.billingMethod || "hourly", attachmentName: att.name,
          });
        }
      }
      const customer = recs.customers.find((x) => x.id === draft.customerId)!;
      const jobName = `${names.length > 1 ? `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}` : names[0]} work`;
      const totals = invoiceTotals(lines.reduce((s, l) => s + l.amount, 0), recs.taxRate);
      const rows = [{ label: "Customer", value: customer.name }, { label: "Job", value: jobName }];
      if (draft.day) rows.push({ label: "Proposed date", value: formatDay(draft.day) });
      return propose(env, recs, ctx, draft, "create_quote", {
        customerId: customer.id, jobName, lines, expectedTotal: totals.total,
        proposedDate: draft.day ? zonedTime(draft.day, draft.time || null, env.tz).toISOString() : null,
      }, {
        title: "Create draft quote", rows, lines,
        totals: { subtotal: totals.subtotal, taxLabel: taxLabel(recs.taxRate), tax: totals.taxAmount, total: totals.total },
        note: "Uses your saved rates. Saved as a Draft; nothing is emailed. To change it, say something like \"add 2 hours of the skid steer\" or \"remove the mulcher\".",
      });
    }

    case "convert_quote": {
      const quotes = await prisma.quote.findMany({ where: { organizationId: env.orgId, status: "Accepted", job: null }, include: { customer: true, lines: true }, orderBy: { createdAt: "desc" }, take: 100 });
      if (!draft.quoteId) {
        if (!quotes.length) return { result: { reply: "There are no accepted quotes waiting to become jobs. Mark a quote as Accepted on the Quotes page first.", links: [{ label: "Open Quotes", href: "/quotes" }] }, context: { ...ctx, draft: undefined } };
        const cands = quotes.map((q) => ({ id: q.id, label: `${q.number} · ${q.customer.name} · ${q.jobName}`, aliases: [q.number, q.customer.name, q.customer.company || "", q.jobName] }));
        let pool = draft.customerId ? cands.filter((c) => quotes.find((q) => q.id === c.id)!.customerId === draft.customerId) : cands;
        if (!pool.length) pool = cands;
        const pick = pickMention(findMentions(scratch._message || "", pool));
        if (pick.match) draft.quoteId = pick.match.id;
        else if (pool.length === 1) draft.quoteId = pool[0].id;
        else return ask("quote", "Which accepted quote should become a job?", pool.slice(0, 6).map((c) => ({ label: c.label, choice: { field: "quote", id: c.id } })));
      }
      const quote = quotes.find((q) => q.id === draft.quoteId);
      if (!quote) return { result: { reply: "That quote isn't available to convert (it may already be a job, or not accepted yet)." }, context: { ...ctx, draft: undefined } };
      const start = draft.day ? zonedTime(draft.day, draft.time || null, env.tz) : quote.proposedDate;
      if (!start) return ask("day", `When should the ${quote.jobName} job start?`, dayOptions());
      const eqLines = quote.lines.filter((l, i, all) => l.lineType === "equipment" && l.equipmentId && all.findIndex((x) => x.equipmentId === l.equipmentId) === i);
      return propose(env, recs, ctx, draft, "convert_quote", { quoteId: quote.id, startDate: start.toISOString() }, {
        title: "Turn quote into job",
        rows: [
          { label: "Quote", value: `${quote.number} · ${formatMoney(quote.total, recs.currency)}` },
          { label: "Customer", value: quote.customer.name },
          { label: "Start", value: describeInstant(start, env.tz) },
          {
            label: eqLines.length > 1 ? "Machines (quoted rates kept)" : "Rate kept",
            value: eqLines.length
              ? eqLines.map((l) => `${recs.equipment.find((e) => e.id === l.equipmentId)?.name || "Machine"} ${formatMoney(l.rate, recs.currency)}/h`).join(", ")
              : "No machine line on the quote",
          },
        ],
      });
    }

    case "complete_job": {
      const j = await needJob(env, recs, draft, scratch, "open");
      if (j) return j.kind === "ask" ? ask("job", j.reply, j.options) : { result: { reply: j.reply, links: j.links, options: j.options }, context: { ...ctx, draft: undefined } };
      const job = await prisma.job.findFirst({ where: { id: draft.jobId, organizationId: env.orgId }, include: { customer: true, equipment: true, invoice: true, machines: { include: { equipment: true }, orderBy: { createdAt: "asc" } }, ...jobCrewInclude } });
      if (!job) return { result: { reply: "I couldn't find that job any more." }, context: { ...ctx, draft: undefined } };
      const crewGap = crewNeedsHours(job);
      if (crewGap) return { result: { reply: crewGap, links: [{ label: "Finish it on the Schedule", href: `/schedule?finish=${job.id}` }] }, context: { ...ctx, draft: undefined } };
      if (scratch._ambiguousItems) return ask("machine", "Which one do you mean?", itemOptions(recs, scratch._ambiguousItems));
      // Machines booked on the job beyond the main one each need their hours too.
      const booked = machinesOf(job).filter((m) => !m.primary);
      if (draft.pendingHours != null && (draft.items?.length || 0) > 1) {
        return ask("hoursFor", `Which one is the ${hoursText(draft.pendingHours)} for?`, draft.items!.map((i) => ({ label: itemName(recs, i), choice: { field: "hoursFor", id: i.id } })));
      }
      for (const m of booked) {
        if (!(draft.items || []).some((i) => i.id === m.equipmentId)) draft.items = [...(draft.items || []), { kind: "machine", id: m.equipmentId }];
      }
      const items = draft.items || [];
      const mainItem = job.equipment ? items.find((i) => i.id === job.equipment!.id) : undefined;
      const attItems = items.filter((i) => i.kind === "attachment");
      const extraItems = items.filter((i) => i.kind === "machine" && i.id !== job.equipmentId);
      let machineHours = mainItem?.hours ?? draft.hours;

      if (job.equipment) {
        if (machineHours == null) {
          if (attItems.length || extraItems.length) {
            const what = attItems.length ? `the ${itemName(recs, attItems[0])}` : `the ${itemName(recs, extraItems[0])}`;
            return ask("hours", `And how many hours on the ${job.equipment.name} itself? Say 0 if you only used ${what}.`, [{ label: `0 – only ${what}`, message: "0 machine hours" }]);
          }
          const own = recs.attachments.filter((a) => a.equipmentId === job.equipmentId);
          return ask("hours", `How many hours did you run the ${job.equipment.name} on "${job.title}"?${own.length ? ` If you only used an attachment, say something like "3 hours of the ${own[0].name}".` : ""}`);
        }
      } else {
        if (!items.length) {
          return ask("machine", `"${job.title}" has no machine assigned. What did you use, and for how long? For example "6 hours on the excavator" or "3 hours of the mulcher".`, itemOptions(recs));
        }
        machineHours = 0;
      }
      for (const it of [...extraItems, ...attItems]) {
        if (it.hours != null) continue;
        const isBooked = booked.some((m) => m.equipmentId === it.id);
        return ask(`itemHours:${it.id}`, isBooked
          ? `The ${itemName(recs, it)} was also booked on this job. How many hours did it run? Say 0 if it wasn't used.`
          : `How many hours of the ${itemName(recs, it)}?`);
      }

      const rate = job.quotedEquipmentRate ?? (job.equipment?.hourlyRate || 0);
      if (machineHours > 0 && !rate) {
        return { result: { reply: `${job.equipment!.name} has no hourly rate saved, so I can't price this. Add the rate on the Equipment page first.`, links: [{ label: "Open Equipment", href: "/equipment" }] }, context: { ...ctx, draft: undefined } };
      }
      // Attachments you report replace the ones planned on the quote; otherwise the planned ones are kept.
      const planned = Array.isArray(job.attachmentUsage) ? (job.attachmentUsage as any[]) : [];
      const attachments: JobAttachment[] = attItems.length
        ? attItems.map((it) => {
            const a = recs.attachments.find((x) => x.id === it.id)!;
            return { id: a.id, name: a.name, rate: a.rate || 0, hours: it.hours!, equipmentId: a.equipmentId };
          })
        : planned.map((a) => ({ id: a.id, name: a.name, rate: Number(a.rate) || 0, hours: Number(a.hours ?? a.quantity) || 0, fromQuote: true, equipmentId: recs.attachments.find((x) => x.id === a.id)?.equipmentId }));
      const missingAtt = attachments.find((a) => a.hours > 0 && !a.rate);
      if (missingAtt) return { result: { reply: `The ${missingAtt.name} has no rate saved, so I can't price it. Add the rate on the Equipment page first.`, links: [{ label: "Open Equipment", href: "/equipment" }] }, context: { ...ctx, draft: undefined } };
      // Booked machines keep the rate agreed at booking; others use their saved rate.
      const extras: JobExtraMachine[] = extraItems.map((it) => {
        const e = recs.equipment.find((x) => x.id === it.id)!;
        const b = booked.find((m) => m.equipmentId === it.id);
        return { id: e.id, name: e.name, unit: e.unitNumber, rate: b ? b.rate || 0 : e.hourlyRate || 0, hours: it.hours!, booked: !!b };
      });
      const missingExtra = extras.find((e) => e.hours > 0 && !e.rate);
      if (missingExtra) return { result: { reply: `${missingExtra.name} has no hourly rate saved, so I can't price it. Add the rate on the Equipment page first.`, links: [{ label: "Open Equipment", href: "/equipment" }] }, context: { ...ctx, draft: undefined } };

      const charges = jobCharges(job, rate, machineHours, recs.taxRate, attachments, extras);
      if (!charges.lines.length) return ask("hours", `There's nothing to bill yet. How many hours did you work? For example "6 hours" or "3 hours of the mulcher".`);

      const rows = [{ label: "Job", value: job.title }, { label: "Customer", value: job.customer.name }];
      if (job.equipment) rows.push({ label: "Machine hours", value: machineHours > 0 ? `${fmtNum(machineHours)} h on ${job.equipment.name}` : `None on ${job.equipment.name} (attachment only)` });
      const attUsed = attachments.filter((a) => a.hours > 0);
      if (attUsed.length) rows.push({ label: attUsed.length > 1 ? "Attachments" : "Attachment", value: attUsed.map((a) => `${a.name} ${fmtNum(a.hours)} h`).join(", ") });
      if (extras.length) rows.push({ label: extras.length > 1 ? "Other machines" : "Other machine", value: extras.map((e) => `${e.name} ${e.hours > 0 ? `${fmtNum(e.hours)} h` : "not used"}`).join(", ") });
      for (const m of meterChanges(job, machineHours, attachments, extras, recs)) rows.push({ label: `${m.name} hour meter`, value: `${fmtNum(m.from)} → ${fmtNum(m.to)} h` });

      return propose(env, recs, ctx, draft, "complete_job", { jobId: job.id, hours: machineHours, rate, attachments, extras, expectedTotal: charges.total }, {
        title: "Finish job and draft invoice",
        rows,
        lines: charges.lines,
        totals: { subtotal: charges.subtotal, taxLabel: taxLabel(charges.taxRate), tax: charges.taxAmount, total: charges.total },
        note: job.invoice ? "This job already has an invoice, so only the job will be completed." : "Marks the job Completed and creates a Draft invoice. Nothing is sent to the customer.",
      });
    }

    case "create_invoice": {
      const j = await needJob(env, recs, draft, scratch, "completed");
      if (j) return j.kind === "ask" ? ask("job", j.reply, j.options) : { result: { reply: j.reply, links: j.links, options: j.options }, context: { ...ctx, draft: undefined } };
      const job = await prisma.job.findFirst({ where: { id: draft.jobId, organizationId: env.orgId }, include: { customer: true, equipment: true, invoice: true, machines: { include: { equipment: true }, orderBy: { createdAt: "asc" } }, ...jobCrewInclude } });
      if (!job) return { result: { reply: "I couldn't find that job any more." }, context: { ...ctx, draft: undefined } };
      if (job.invoice) return { result: { reply: `"${job.title}" already has invoice ${job.invoice.number}.`, links: [{ label: "Open Invoices", href: "/invoices" }] }, context: { ...ctx, draft: undefined } };
      const crewGapInv = crewNeedsHours(job);
      if (crewGapInv) return { result: { reply: crewGapInv, links: [{ label: "Open Schedule", href: "/schedule" }] }, context: { ...ctx, draft: undefined } };
      const anyUsage = !!job.actualHours || job.machines.some((m) => (m.hours || 0) > 0) || (Array.isArray(job.attachmentUsage) && (job.attachmentUsage as any[]).some((a) => Number(a.hours ?? a.quantity) > 0));
      if (!anyUsage) return { result: { reply: `"${job.title}" has no worked hours saved. Tell me "finish the ${job.customer.name} job, we worked 8 hours" or update it on the Schedule page.` }, context: { ...ctx, draft: undefined } };
      const rate = job.quotedEquipmentRate ?? (job.equipment?.hourlyRate || 0);
      const charges = jobCharges(job, rate, job.actualHours || 0, recs.taxRate, undefined, extraMachineCharges(job).map((e) => ({ id: "", ...e })));
      if (charges.missing.length || !charges.lines.length) return { result: { reply: `I can't price this job: missing ${charges.missing.join(", ") || "billable lines"}. Check the machine's rate on the Equipment page.` }, context: { ...ctx, draft: undefined } };
      return propose(env, recs, ctx, draft, "create_invoice", { jobId: job.id, rate, expectedTotal: charges.total }, {
        title: "Create draft invoice",
        rows: [{ label: "Job", value: job.title }, { label: "Customer", value: job.customer.name }],
        lines: charges.lines,
        totals: { subtotal: charges.subtotal, taxLabel: taxLabel(charges.taxRate), tax: charges.taxAmount, total: charges.total },
        note: "Saved as a Draft. Nothing is sent to the customer.",
      });
    }
  }
  return { result: unknownReply(), context: { ...ctx, draft: undefined } };
}

type Need = { kind: "ask"; reply: string; options?: Option[] } | { kind: "unknownCustomer"; name: string };

function needCustomer(recs: Records, draft: Draft, scratch: any): Need | null {
  if (draft.customerId && recs.customers.some((c) => c.id === draft.customerId)) return null;
  if (scratch._ambiguousCustomers) {
    return { kind: "ask", reply: "Which customer do you mean?", options: (scratch._ambiguousCustomers as Mention[]).map((m) => ({ label: m.label, choice: { field: "customer", id: m.id } })) };
  }
  if (scratch._unknownCustomer) return { kind: "unknownCustomer", name: scratch._unknownCustomer };
  if (!recs.customers.length) return { kind: "ask", reply: "You don't have any customers yet. Add one first, for example: \"add customer Smith Excavating\"." };
  return {
    kind: "ask",
    reply: "Which customer is this for?",
    options: recs.customers.slice(0, 6).map((c) => ({ label: c.name, choice: { field: "customer", id: c.id } })),
  };
}

function parkForNewCustomer(ctx: AgentContext, draft: Draft, need: { name: string }) {
  const name = need.name;
  return {
    result: {
      reply: `I couldn't find a customer called "${name}" in your records. Do you want to add them as a new customer, or pick an existing one?`,
      options: [{ label: `Add customer ${name}`, message: `Add customer ${name}` }],
      links: [{ label: "Open Customers", href: "/customers" }],
    } as AgentReply,
    context: { ...ctx, draft: stripScratch({ ...draft, awaiting: "customer" }), parked: stripScratch({ ...draft, awaiting: undefined }) },
  };
}

function needMachine(recs: Records, draft: Draft, scratch: any, optional: boolean): { reply: string; options?: Option[] } | null {
  if (draft.equipmentId && recs.equipment.some((e) => e.id === draft.equipmentId)) return null;
  if (optional && draft.noMachine) return null;
  if (scratch._ambiguousEquipment) {
    return { reply: "Which machine do you mean?", options: (scratch._ambiguousEquipment as Mention[]).map((m) => ({ label: m.label, choice: { field: "machine", id: m.id } })) };
  }
  if (!recs.equipment.length) {
    if (optional) { draft.noMachine = true; return null; }
    return { reply: "You don't have any machines saved yet. Add one on the Equipment page with its hourly rate, then I can quote it." };
  }
  if (recs.equipment.length === 1 && !scratch._unknownMachine) { draft.equipmentId = recs.equipment[0].id; return null; }
  const options: Option[] = recs.equipment.slice(0, 8).map((e) => ({ label: equipmentLabel(e), choice: { field: "machine", id: e.id } }));
  if (optional) options.push({ label: "No machine yet", choice: { field: "machine", id: "none" } });
  const intro = scratch._unknownMachine ? `I couldn't find a machine called "${scratch._unknownMachine}". ` : "";
  return { reply: `${intro}Which machine ${optional ? "will you use" : "should I quote"}?`, options };
}

async function needJob(env: Env, recs: Records, draft: Draft, scratch: any, kind: "open" | "completed"):
  Promise<{ kind: "ask"; reply: string; options?: Option[] } | { kind: "stop"; reply: string; links?: LinkOut[]; options?: Option[] } | null> {
  const where = kind === "open"
    ? { organizationId: env.orgId, status: OPEN_JOB }
    : { organizationId: env.orgId, status: "Completed", invoice: null };
  const jobs = await prisma.job.findMany({ where, include: { customer: true, equipment: true }, orderBy: { startDate: "asc" }, take: 200 });
  if (draft.jobId && jobs.some((j) => j.id === draft.jobId)) return null;
  const nothingToBill = async (who?: string) => {
    // "Invoice the Smith job" when that job already has an invoice: say so, rather than "nothing to bill".
    const billed = await prisma.job.findMany({
      where: { organizationId: env.orgId, status: "Completed", invoice: { isNot: null }, ...(draft.customerId ? { customerId: draft.customerId } : {}) },
      include: { invoice: { select: { number: true, status: true } } }, orderBy: { completedAt: "desc" }, take: 100,
    });
    const named = pickMention(findMentions(scratch._message || "", billed.map((j) => ({ id: j.id, label: j.title, aliases: [j.title] })))).match;
    const already = billed.find((j) => j.id === named?.id);
    if (already?.invoice) {
      return {
        kind: "stop" as const,
        reply: `"${already.title}" already has invoice ${already.invoice.number} (${already.invoice.status.toLowerCase()}).${already.invoice.status === "Draft" ? " Review and issue it on the Invoices page." : ""}`,
        links: [{ label: "Open Invoices", href: "/invoices" }],
        options: [] as Option[],
      };
    }
    const open = await prisma.job.findMany({
      where: { organizationId: env.orgId, status: OPEN_JOB, ...(draft.customerId ? { customerId: draft.customerId } : {}) },
      orderBy: { startDate: "asc" }, take: 3, select: { title: true },
    });
    return {
      kind: "stop" as const,
      reply: `${who ? `${who} has` : "There are"} no finished jobs waiting for an invoice. A job gets invoiced after it's finished, so I know the hours.`
        + (open.length ? " Want to finish one of these first?" : ""),
      options: open.map((j) => ({ label: `Finish ${j.title}`, message: `Finish the ${j.title} job` })),
      links: [{ label: "Open Invoices", href: "/invoices" }],
    };
  };
  if (!jobs.length) {
    return kind === "open"
      ? { kind: "stop", reply: "You don't have any open jobs right now.", links: [{ label: "Open Schedule", href: "/schedule" }], options: [{ label: "Book a job", message: "I need to book a job" }] }
      : nothingToBill(draft.customerId ? recs.customers.find((c) => c.id === draft.customerId)?.name : undefined);
  }
  let pool = draft.customerId ? jobs.filter((j) => j.customerId === draft.customerId) : jobs;
  if (draft.customerId && !pool.length) {
    const name = recs.customers.find((c) => c.id === draft.customerId)?.name || "that customer";
    return kind === "open"
      ? { kind: "stop", reply: `${name} has no open jobs.`, options: [{ label: `Book ${name}`, message: `Book ${name}` }] }
      : nothingToBill(name);
  }
  if (!draft.customerId) {
    const mention = pickMention(findMentions(scratch._message || "", pool.map((j) => ({ id: j.id, label: j.title, aliases: [j.title, j.location || ""] }))));
    if (mention.match) { draft.jobId = mention.match.id; return null; }
  }
  if (pool.length === 1 && (draft.customerId || jobs.length === 1)) { draft.jobId = pool[0].id; return null; }
  if (scratch._unknownCustomer && !draft.customerId) pool = jobs;
  return {
    kind: "ask",
    reply: draft.customerId ? "Which of their jobs?" : "Which job?",
    options: pool.slice(0, 8).map((j) => ({ label: `${j.title}${j.startDate ? ` · ${describeInstant(j.startDate, env.tz, true)}` : ""}`, choice: { field: "job", id: j.id } })),
  };
}

// ---------- confirmation ----------

async function propose(env: Env, recs: Records, ctx: AgentContext, draft: Draft, tool: string, payload: Record<string, unknown>, card: Omit<Card, "actionId" | "currency">) {
  if (ctx.pendingActionId) await cancelAction(env.orgId, ctx.pendingActionId);
  const action = await prisma.aiAction.create({
    data: {
      tool,
      payload: JSON.parse(JSON.stringify(payload)),
      status: "pending",
      idempotencyKey: `${env.conversationId}:${tool}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      conversationId: env.conversationId,
      organizationId: env.orgId,
      userId: env.userId,
    },
  });
  const full: Card = { ...card, actionId: action.id, currency: recs.currency };
  return {
    result: { reply: "Here's what I'll do. Nothing is saved until you confirm.", card: full },
    context: { ...ctx, draft: stripScratch({ ...draft, awaiting: undefined }), pendingActionId: action.id, parked: tool === "create_customer" ? ctx.parked : undefined },
  };
}

async function cancelAction(orgId: string, actionId: string) {
  await prisma.aiAction.updateMany({ where: { id: actionId, organizationId: orgId, status: "pending" }, data: { status: "cancelled" } });
}

export async function confirmAction(env: Env, ctx: AgentContext, actionId: string): Promise<{ result: AgentReply; context: AgentContext }> {
  const action = await prisma.aiAction.findFirst({ where: { id: actionId, organizationId: env.orgId } });
  const cleared: AgentContext = { ...ctx, pendingActionId: undefined, draft: undefined };
  if (!action) return { result: { reply: "I couldn't find that request. Please ask again." }, context: cleared };
  if (action.status === "completed") return { result: { reply: "That was already saved.", links: linksFor(action.tool, action.result as any) }, context: cleared };
  if (action.status !== "pending") return { result: { reply: `That request was ${action.status}. Ask again if you still need it.` }, context: cleared };
  if (Date.now() - action.createdAt.getTime() > ACTION_TTL_MS) {
    await prisma.aiAction.update({ where: { id: action.id }, data: { status: "expired" } });
    return { result: { reply: "That preview is more than 30 minutes old, so I didn't save it. Ask again and I'll prepare a fresh one with current figures." }, context: cleared };
  }
  // Lock the action so a double tap can't save twice.
  const locked = await prisma.aiAction.updateMany({ where: { id: action.id, status: "pending" }, data: { status: "running" } });
  if (!locked.count) return { result: { reply: "That request is already being saved." }, context: cleared };

  let outcome: { ok: true; reply: string; links: LinkOut[]; data: Record<string, unknown> } | { ok: false; reply: string };
  try {
    outcome = await execute(env, action.tool, action.payload as any);
  } catch (err: any) {
    console.error("[assistant] action failed", action.tool, err);
    outcome = { ok: false, reply: "Something went wrong while saving, so nothing was changed. Please try again, or do it from the page directly." };
  }
  await prisma.aiAction.update({
    where: { id: action.id },
    data: { status: outcome.ok ? "completed" : "failed", result: outcome.ok ? (outcome.data as any) : { error: outcome.reply }, executedAt: new Date() },
  });

  // If this was a new customer added mid-request, carry on with the earlier request.
  if (outcome.ok && action.tool === "create_customer" && ctx.parked) {
    const recs = await loadRecords(env.orgId);
    const resumed = { ...ctx.parked, customerId: String(outcome.data.customerId) };
    const next = await plan(env, recs, { pendingActionId: undefined, parked: undefined }, resumed);
    return { result: { ...next.result, reply: `${outcome.reply} ${next.result.reply}`, links: outcome.links }, context: next.context };
  }
  return { result: { reply: outcome.reply, links: outcome.ok ? outcome.links : undefined, ok: outcome.ok }, context: { ...cleared, parked: undefined } };
}

async function execute(env: Env, tool: string, p: any): Promise<{ ok: true; reply: string; links: LinkOut[]; data: Record<string, unknown> } | { ok: false; reply: string }> {
  const orgId = env.orgId;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { taxRate: true, currency: true, defaultNotes: true } });
  const currency = org?.currency || "CAD";

  switch (tool) {
    case "create_customer": {
      const name = String(p.customer?.name || "").trim();
      if (!name) return { ok: false, reply: "The customer needs a name." };
      const dupe = await prisma.customer.findFirst({ where: { organizationId: orgId, archivedAt: null, name: { equals: name, mode: "insensitive" } } });
      if (dupe) return { ok: false, reply: `You already have a customer called ${dupe.name}.` };
      const c = await prisma.customer.create({ data: { name, email: p.customer.email || null, phone: p.customer.phone || null, organizationId: orgId } });
      return { ok: true, reply: `Added ${c.name} to your customers.`, links: [{ label: "Open Customers", href: "/customers" }], data: { customerId: c.id } };
    }
    case "create_employee": {
      const v = readEmployee(p.employee);
      if (!v.ok) return { ok: false, reply: v.error };
      const dupe = await prisma.employee.findFirst({ where: { organizationId: orgId, active: true, name: { equals: v.data.name, mode: "insensitive" } } });
      if (dupe) return { ok: false, reply: `You already have an employee called ${dupe.name}.` };
      const data = { ...v.data };
      delete data.active; // a new employee is always active
      const emp = await prisma.employee.create({ data: { ...data, organizationId: orgId } });
      return {
        ok: true,
        reply: `Added ${emp.name} to your employees. You can now put them on jobs${emp.email ? ", and invite them to the crew app from the Employees page" : ""}.`,
        links: [{ label: "Open Employees", href: "/employees" }],
        data: { employeeId: emp.id },
      };
    }
    case "create_job": {
      const customer = await prisma.customer.findFirst({ where: { id: p.customerId, organizationId: orgId, archivedAt: null } });
      if (!customer) return { ok: false, reply: "That customer no longer exists or was archived, so nothing was saved." };
      const ids: string[] = Array.isArray(p.equipmentIds) ? p.equipmentIds : p.equipmentId ? [p.equipmentId] : [];
      const found = ids.length ? await prisma.equipment.findMany({ where: { id: { in: ids }, organizationId: orgId } }) : [];
      if (found.length !== ids.length) return { ok: false, reply: "One of those machines no longer exists, so nothing was saved." };
      const [main, ...extras] = ids.map((id) => found.find((m) => m.id === id)!);
      const job = await prisma.job.create({
        data: {
          title: p.title, organizationId: orgId, customerId: customer.id, equipmentId: main?.id || null,
          quotedEquipmentRate: main?.hourlyRate || null, startDate: new Date(p.startDate), status: "Scheduled",
          machines: extras.length ? { create: extras.map((m) => ({ equipmentId: m.id, rate: m.hourlyRate || null })) } : undefined,
        },
      });
      return { ok: true, reply: `Job scheduled for ${customer.name} on ${describeInstant(job.startDate!, env.tz, false, p.timeSet)}.`, links: [{ label: "Open Schedule", href: "/schedule" }], data: { jobId: job.id } };
    }
    case "reschedule_job": {
      const job = await prisma.job.findFirst({ where: { id: p.jobId, organizationId: orgId } });
      if (!job) return { ok: false, reply: "That job no longer exists." };
      if (job.status === "Completed") return { ok: false, reply: "That job is already completed, so I didn't move it." };
      const start = new Date(p.startDate);
      const end = job.endDate && job.startDate ? new Date(start.getTime() + (job.endDate.getTime() - job.startDate.getTime())) : job.endDate;
      await prisma.job.update({ where: { id: job.id }, data: { startDate: start, endDate: end } });
      return { ok: true, reply: `Moved "${job.title}" to ${describeInstant(start, env.tz)}.`, links: [{ label: "Open Schedule", href: "/schedule" }], data: { jobId: job.id } };
    }
    case "create_quote": {
      const customer = await prisma.customer.findFirst({ where: { id: p.customerId, organizationId: orgId, archivedAt: null } });
      if (!customer) return { ok: false, reply: "That customer no longer exists or was archived, so nothing was saved." };
      // Re-check every rate against the saved records; refuse if anything changed since the preview.
      for (const l of p.lines) {
        if (l.equipmentId) {
          const e = await prisma.equipment.findFirst({ where: { id: l.equipmentId, organizationId: orgId } });
          if (!e || e.hourlyRate !== l.rate) return { ok: false, reply: "The machine's rate changed since I prepared this, so I didn't save it. Ask again for an updated quote." };
        }
        if (l.attachmentId) {
          const a = await prisma.attachment.findFirst({ where: { id: l.attachmentId, organizationId: orgId } });
          if (!a || a.rate !== l.rate) return { ok: false, reply: "The attachment's rate changed since I prepared this, so I didn't save it. Ask again for an updated quote." };
        }
      }
      const totals = invoiceTotals(p.lines.reduce((s: number, l: any) => s + l.amount, 0), org?.taxRate || 0);
      if (totals.total !== p.expectedTotal) return { ok: false, reply: "Your tax rate changed since I prepared this, so I didn't save it. Ask again for an updated quote." };
      const quote = await prisma.$transaction(async (tx) => tx.quote.create({
        data: {
          number: await allocateQuoteNumber(tx, orgId), jobName: p.jobName, status: "Draft", organizationId: orgId, customerId: customer.id,
          proposedDate: p.proposedDate ? new Date(p.proposedDate) : null,
          subtotal: totals.subtotal, taxRate: org?.taxRate || 0, taxAmount: totals.taxAmount, total: totals.total,
          lines: { create: p.lines.map((l: any) => ({ description: l.description, quantity: l.quantity, unit: l.unit, rate: l.rate, amount: l.amount, equipmentId: l.equipmentId || null, attachmentId: l.attachmentId || null, lineType: l.lineType, billingMethod: l.billingMethod || null, attachmentName: l.attachmentName || null })) },
        },
      }));
      return { ok: true, reply: `Draft quote ${quote.number} saved for ${customer.name}: ${formatMoney(quote.total, currency)}. It hasn't been sent.`, links: [{ label: `Open quote ${quote.number}`, href: "/quotes" }], data: { quoteId: quote.id, number: quote.number } };
    }
    case "convert_quote": {
      const quote = await prisma.quote.findFirst({ where: { id: p.quoteId, organizationId: orgId }, include: { job: true, lines: true, customer: true } });
      if (!quote) return { ok: false, reply: "That quote no longer exists." };
      if (quote.job) return { ok: false, reply: "That quote has already been turned into a job." };
      if (quote.status !== "Accepted") return { ok: false, reply: "Only accepted quotes can become jobs." };
      const ids = [...new Set(quote.lines.filter((l) => l.lineType === "equipment" && l.equipmentId).map((l) => l.equipmentId as string))];
      const found = ids.length ? await prisma.equipment.findMany({ where: { id: { in: ids }, organizationId: orgId } }) : [];
      const [main, ...extras] = ids.map((id) => found.find((m) => m.id === id)).filter(Boolean) as typeof found;
      const job = await prisma.job.create({
        data: {
          title: quote.jobName, organizationId: orgId, customerId: quote.customerId, quoteId: quote.id, equipmentId: main?.id || null,
          startDate: new Date(p.startDate), location: quote.location, notes: quote.notes, status: "Scheduled", quotedEquipmentRate: main ? rateFor(main, quote.lines) : null,
          machines: extras.length ? { create: extras.map((m) => ({ equipmentId: m.id, rate: rateFor(m, quote.lines) })) } : undefined,
          attachmentUsage: quote.lines.filter((l) => l.lineType === "attachment" && l.attachmentId).map((l) => ({ id: l.attachmentId, name: l.attachmentName || l.description, rate: l.rate, hours: l.quantity, quantity: l.quantity, unit: l.unit, amount: l.amount, billingMethod: l.billingMethod })),
        },
      });
      return { ok: true, reply: `Quote ${quote.number} is now a scheduled job for ${quote.customer.name}.`, links: [{ label: "Open Schedule", href: "/schedule" }], data: { jobId: job.id } };
    }
    case "complete_job": {
      const job = await prisma.job.findFirst({ where: { id: p.jobId, organizationId: orgId }, include: { customer: true, equipment: true, invoice: true, machines: true, ...jobCrewInclude } });
      if (!job) return { ok: false, reply: "That job no longer exists." };
      if (job.status === "Completed") return { ok: false, reply: "That job is already completed." };
      const hours = Number(p.hours) || 0;
      if (hours > 0 && !job.equipment) return { ok: false, reply: "That job no longer has a machine assigned, so I couldn't price it." };
      const attachments: JobAttachment[] = Array.isArray(p.attachments) ? p.attachments : [];
      const extras: JobExtraMachine[] = Array.isArray(p.extras) ? p.extras : [];
      // Re-check rates against saved records (quoted attachment rates are kept as quoted).
      for (const a of attachments) {
        if (a.fromQuote) continue;
        const saved = await prisma.attachment.findFirst({ where: { id: a.id, organizationId: orgId } });
        if (!saved || saved.rate !== a.rate) return { ok: false, reply: "An attachment's rate changed since I prepared this, so nothing was saved. Ask again for an updated preview." };
      }
      const extraSaved = [];
      for (const e of extras) {
        const saved = await prisma.equipment.findFirst({ where: { id: e.id, organizationId: orgId } });
        const bookedRow = job.machines.find((m) => m.equipmentId === e.id);
        const expected = bookedRow ? bookedRow.rate ?? (saved?.hourlyRate || 0) : saved?.hourlyRate;
        if (!saved || (e.hours > 0 && expected !== e.rate)) return { ok: false, reply: "A machine's rate changed since I prepared this, so nothing was saved. Ask again for an updated preview." };
        extraSaved.push(saved);
      }
      const rate = job.quotedEquipmentRate ?? (job.equipment?.hourlyRate || 0);
      const charges = jobCharges(job, rate, hours, org?.taxRate || 0, attachments, extras);
      if (rate !== p.rate || charges.total !== p.expectedTotal) return { ok: false, reply: "The rates changed since I prepared this, so nothing was saved. Ask again for an updated preview." };
      const recs = await loadRecords(orgId);
      const meters = meterChanges(job, hours, attachments, extras, recs);
      const result = await prisma.$transaction(async (tx) => {
        await tx.job.update({
          where: { id: job.id },
          data: {
            status: "Completed", completedAt: new Date(), actualHours: hours,
            actualAttachmentHours: attachments.reduce((s, a) => s + (a.hours || 0), 0) || null,
            attachmentUsage: attachments.map((a) => ({ id: a.id, name: a.name, rate: a.rate, hours: a.hours, quantity: a.hours, unit: "hours", amount: round2(a.rate * a.hours) })),
          },
        });
        // Every other machine is saved on the job with its hours and rate, so utilization and invoices see it.
        for (const e of extras) {
          await tx.jobMachine.upsert({
            where: { jobId_equipmentId: { jobId: job.id, equipmentId: e.id } },
            create: { jobId: job.id, equipmentId: e.id, rate: e.rate || null, hours: e.hours },
            update: { hours: e.hours },
          });
        }
        for (const m of meters) await tx.equipment.update({ where: { id: m.id }, data: { hourMeter: m.to } });
        if (job.invoice) return null;
        return tx.invoice.create({
          data: {
            number: await allocateInvoiceNumber(tx, orgId), status: "Draft", organizationId: orgId, customerId: job.customerId, jobId: job.id,
            notes: org?.defaultNotes || null, subtotal: charges.subtotal, taxRate: charges.taxRate, taxAmount: charges.taxAmount, total: charges.total,
            lines: { create: charges.lines },
          },
        });
      });
      if (!result) return { ok: true, reply: `"${job.title}" is marked completed. It already had an invoice, so I didn't make another.`, links: [{ label: "Open Invoices", href: "/invoices" }], data: { jobId: job.id } };
      return { ok: true, reply: `"${job.title}" is completed and draft invoice ${result.number} (${formatMoney(result.total, currency)}) is ready to review. It hasn't been sent.`, links: [{ label: `Open invoice ${result.number}`, href: "/invoices" }], data: { jobId: job.id, invoiceId: result.id, invoiceNumber: result.number } };
    }

    case "create_invoice": {
      const job = await prisma.job.findFirst({ where: { id: p.jobId, organizationId: orgId }, include: { customer: true, equipment: true, invoice: true, machines: { include: { equipment: true }, orderBy: { createdAt: "asc" } }, ...jobCrewInclude } });
      if (!job) return { ok: false, reply: "That job no longer exists." };
      if (job.invoice) return { ok: false, reply: `That job already has invoice ${job.invoice.number}.` };
      const rate = job.quotedEquipmentRate ?? (job.equipment?.hourlyRate || 0);
      const charges = jobCharges(job, rate, job.actualHours || 0, org?.taxRate || 0, undefined, extraMachineCharges(job).map((e) => ({ id: "", ...e })));
      if (rate !== p.rate || charges.total !== p.expectedTotal) return { ok: false, reply: "The figures changed since I prepared this, so nothing was saved. Ask again for an updated preview." };
      const inv = await prisma.$transaction(async (tx) => tx.invoice.create({
        data: {
          number: await allocateInvoiceNumber(tx, orgId), status: "Draft", organizationId: orgId, customerId: job.customerId, jobId: job.id,
          notes: job.completionNotes || org?.defaultNotes || null, subtotal: charges.subtotal, taxRate: charges.taxRate, taxAmount: charges.taxAmount, total: charges.total,
          lines: { create: charges.lines },
        },
      }));
      return { ok: true, reply: `Draft invoice ${inv.number} (${formatMoney(inv.total, currency)}) is ready to review. It hasn't been sent.`, links: [{ label: `Open invoice ${inv.number}`, href: "/invoices" }], data: { invoiceId: inv.id, invoiceNumber: inv.number } };
    }
  }
  return { ok: false, reply: "I can't do that kind of change." };
}

type JobAttachment = { id: string; name: string; rate: number; hours: number; fromQuote?: boolean; equipmentId?: string | null };
type JobExtraMachine = { id: string; name: string; unit?: string | null; rate: number; hours: number; booked?: boolean };

/** Crew billed as labour need their hours before the job can be priced. Returns what to tell the user, or null. */
function crewNeedsHours(job: Parameters<typeof crewOf>[0]) {
  const { missing } = labourCharges(crewOf(job));
  if (!missing.length) return null;
  return `I can't price this yet: ${missing.join(" and ")} ${missing.length > 1 || missing[0].endsWith("hours") ? "aren't" : "isn't"} entered. Finish the job on the Schedule page so you can enter everyone's hours, or mark them as included in the machine rate.`;
}

function jobCharges(
  job: { equipment: { name: string; unitNumber: string } | null; attachmentUsage: unknown; fuelCost: number | null; crew?: Parameters<typeof crewOf>[0]["crew"] },
  rate: number, hours: number, taxRate: number, attachmentsOverride?: JobAttachment[], extras: JobExtraMachine[] = [],
) {
  const attachments = attachmentsOverride
    ? attachmentsOverride.map((a) => ({ id: a.id, name: a.name, rate: a.rate, hours: a.hours }))
    : Array.isArray(job.attachmentUsage)
      ? (job.attachmentUsage as any[]).map((a) => ({ id: a.id, name: a.name, rate: Number(a.rate) || 0, hours: Number(a.hours ?? a.quantity) || 0 }))
      : [];
  return calculateJobCharges({
    equipmentName: job.equipment?.name, equipmentUnit: job.equipment?.unitNumber, equipmentRate: rate,
    actualHours: hours, attachments, extraMachines: extras.map((e) => ({ name: e.name, unit: e.unit, rate: e.rate, hours: e.hours })),
    labour: labourCharges(crewOf(job)).labour,
    fuelCost: job.fuelCost, taxRate,
  });
}

/** Hour meter changes: each machine counts its own hours plus the attachment hours run on it (same rule as the Schedule page). */
function meterChanges(
  job: { equipment: { id: string; name: string; hourMeter: number | null } | null },
  hours: number, attachments: JobAttachment[], extras: JobExtraMachine[], recs: Records,
) {
  const machineHours = [
    ...(job.equipment ? [{ equipmentId: job.equipment.id, hours }] : []),
    ...extras.map((e) => ({ equipmentId: e.id, hours: e.hours })),
  ];
  const owners = Object.fromEntries(attachments.map((a) => [a.id, a.equipmentId ?? recs.attachments.find((x) => x.id === a.id)?.equipmentId]));
  const add = meterAdditions(machineHours, attachments, owners);
  const out: { id: string; name: string; from: number; to: number }[] = [];
  for (const [id, h] of Object.entries(add)) {
    const m = job.equipment?.id === id ? job.equipment : recs.equipment.find((x) => x.id === id);
    if (m) out.push({ id, name: m.name, from: m.hourMeter ?? 0, to: (m.hourMeter ?? 0) + h });
  }
  return out;
}

function linksFor(tool: string, result: any): LinkOut[] {
  if (result?.invoiceNumber) return [{ label: `Open invoice ${result.invoiceNumber}`, href: "/invoices" }];
  if (tool === "create_quote") return [{ label: "Open Quotes", href: "/quotes" }];
  if (tool === "create_customer") return [{ label: "Open Customers", href: "/customers" }];
  if (tool === "create_employee") return [{ label: "Open Employees", href: "/employees" }];
  return [{ label: "Open Schedule", href: "/schedule" }];
}

// ---------- questions (read-only) ----------

async function answerQuestion(env: Env, recs: Records, intent: string, message: string): Promise<AgentReply> {
  const orgId = env.orgId;
  const money = (n: number) => formatMoney(n, recs.currency);
  const eqPick = pickMention(findMentions(message, recs.equipmentCands));
  const custPick = pickMention(findMentions(message, recs.customerCands));

  switch (intent) {
    case "briefing": {
      const day = extractDay(message, env.tz, env.now) || todayIn(env.tz, env.now);
      const isToday = sameDay(day, todayIn(env.tz, env.now));
      const [jobs, outstanding, due] = await Promise.all([
        prisma.job.findMany({
          where: { organizationId: orgId, status: { not: "Cancelled" }, startDate: { gte: zonedTime(day, "00:00", env.tz), lte: zonedTime(day, "23:59", env.tz) } },
          include: { customer: { select: { name: true } }, equipment: { select: { name: true } }, machines: { include: { equipment: { select: { name: true } } } } }, orderBy: { startDate: "asc" },
        }),
        outstandingInvoices(orgId),
        maintenanceDue(orgId),
      ]);
      const label = isToday ? "today" : `on ${formatDay(day)}`;
      const jobLines = jobs.map((j) => `• ${clockLabel(j.startDate!, env.tz)}${j.title} – ${j.customer.name}${j.equipment || j.machines.length ? `, ${[j.equipment?.name, ...j.machines.map((m) => m.equipment.name)].filter(Boolean).join(" & ")}` : ", no machine assigned"} (${j.status})`);
      const parts = [jobs.length ? `${jobs.length} job${jobs.length === 1 ? "" : "s"} ${label}:\n${jobLines.join("\n")}` : `No jobs scheduled ${label}.`];
      if (isToday) {
        parts.push(outstanding.invoices.length ? `Unpaid invoices: ${outstanding.invoices.length}, ${money(outstanding.total)} outstanding${outstanding.overdue ? ` (${outstanding.overdue} overdue)` : ""}.` : "No unpaid invoices.");
        parts.push(due.length ? `Maintenance: ${due.map((d) => `${d.name} (${d.status.toLowerCase()})`).join(", ")}.` : "No maintenance due.");
      }
      return { reply: parts.join("\n\n"), links: [{ label: "Open Schedule", href: "/schedule" }] };
    }
    case "outstanding": {
      const o = await outstandingInvoices(orgId);
      if (!o.invoices.length) return { reply: `Nothing outstanding. Every issued invoice is paid.${o.drafts ? ` (${o.drafts} draft invoice${o.drafts === 1 ? " hasn't" : "s haven't"} been issued yet.)` : ""}`, links: [{ label: "Open Invoices", href: "/invoices" }] };
      const list = o.invoices.slice(0, 10).map((i) => `• ${i.number} – ${i.customer}: ${money(i.balance)}${i.status === "Overdue" ? " (overdue)" : ""}`);
      return {
        reply: `${money(o.total)} outstanding across ${o.invoices.length} invoice${o.invoices.length === 1 ? "" : "s"}:\n${list.join("\n")}${o.invoices.length > 10 ? `\n…and ${o.invoices.length - 10} more.` : ""}${o.drafts ? `\n\n${o.drafts} draft invoice${o.drafts === 1 ? " is" : "s are"} not issued yet and not counted.` : ""}`,
        links: [{ label: "Open Invoices", href: "/invoices" }],
      };
    }
    case "maintenance": {
      const due = await maintenanceDue(orgId);
      if (!due.length) return { reply: "No machines are overdue or due for service in the next two weeks, based on the service intervals you've set.", links: [{ label: "Open Maintenance", href: "/maintenance" }] };
      return { reply: `Service needed:\n${due.map((d) => `• ${d.name}: ${d.status}${d.detail ? ` – ${d.detail}` : ""}`).join("\n")}`, links: [{ label: "Open Maintenance", href: "/maintenance" }] };
    }
    case "availability": {
      const day = extractDay(message, env.tz, env.now) || todayIn(env.tz, env.now);
      const machines = eqPick.match ? recs.equipment.filter((e) => e.id === eqPick.match!.id) : recs.equipment;
      if (!machines.length) return { reply: "You don't have any machines saved yet.", links: [{ label: "Open Equipment", href: "/equipment" }] };
      const jobs = await prisma.job.findMany({
        where: {
          organizationId: orgId, status: OPEN_JOB, startDate: { gte: zonedTime(day, "00:00", env.tz), lte: zonedTime(day, "23:59", env.tz) },
          OR: [{ equipmentId: { in: machines.map((m) => m.id) } }, { machines: { some: { equipmentId: { in: machines.map((m) => m.id) } } } }],
        },
        include: { customer: { select: { name: true } }, machines: { select: { equipmentId: true } } },
      });
      const lines = machines.map((m) => {
        const booked = jobs.filter((j) => j.equipmentId === m.id || j.machines.some((x) => x.equipmentId === m.id));
        if (m.status !== "Available" && m.status !== "In Use") return `• ${equipmentLabel(m)}: ${m.status.toLowerCase()}`;
        return booked.length ? `• ${equipmentLabel(m)}: booked (${booked.map((b) => b.customer.name).join(", ")})` : `• ${equipmentLabel(m)}: free`;
      });
      return { reply: `${sameDay(day, todayIn(env.tz, env.now)) ? "Today" : formatDay(day)}:\n${lines.join("\n")}` };
    }
    case "rates": {
      const machines = eqPick.match ? recs.equipment.filter((e) => e.id === eqPick.match!.id) : recs.equipment;
      if (!machines.length) return { reply: "You don't have any machines saved yet.", links: [{ label: "Open Equipment", href: "/equipment" }] };
      const atts = await prisma.attachment.findMany({ where: { organizationId: orgId, equipmentId: { in: machines.map((m) => m.id) } }, select: { name: true, rate: true, billingMethod: true, equipmentId: true } });
      const lines = machines.map((m) => {
        const rate = [m.hourlyRate ? `${money(m.hourlyRate)}/h` : null, m.dailyRate ? `${money(m.dailyRate)}/day` : null].filter(Boolean).join(", ") || "no rate saved";
        const a = atts.filter((x) => x.equipmentId === m.id).map((x) => `${x.name} ${x.rate ? `${money(x.rate)}/${x.billingMethod === "daily" ? "day" : x.billingMethod === "per-job" ? "job" : "h"}` : "no rate"}`);
        return `• ${equipmentLabel(m)}: ${rate}${a.length ? ` · attachments: ${a.join(", ")}` : ""}`;
      });
      return { reply: lines.join("\n"), links: [{ label: "Open Equipment", href: "/equipment" }] };
    }
    case "find_customer": {
      const ids = custPick.match ? [custPick.match.id] : (custPick.ambiguous || []).map((m) => m.id);
      if (!ids.length) {
        return { reply: recs.customers.length ? `I couldn't find that customer. You have ${recs.customers.length}: ${recs.customers.slice(0, 8).map((c) => c.name).join(", ")}${recs.customers.length > 8 ? "…" : ""}.` : "You don't have any customers yet.", links: [{ label: "Open Customers", href: "/customers" }] };
      }
      const found = await prisma.customer.findMany({
        where: { id: { in: ids }, organizationId: orgId },
        include: { jobs: { where: { status: OPEN_JOB }, select: { id: true } }, invoices: { where: { status: { notIn: ["Paid", "Void", "Draft"] } }, select: { total: true, amountPaid: true } } },
      });
      const lines = found.map((c) => {
        const owing = c.invoices.reduce((s, i) => s + Math.max(0, i.total - i.amountPaid), 0);
        const contact = [c.phone, c.email].filter(Boolean).join(" · ") || "no phone or email saved";
        return `• ${c.name}${c.company ? ` (${c.company})` : ""}: ${contact}. ${c.jobs.length} open job${c.jobs.length === 1 ? "" : "s"}, ${money(owing)} owing.`;
      });
      return { reply: lines.join("\n"), links: [{ label: "Open Customers", href: "/customers" }] };
    }
    case "find_job": {
      const jobs = await prisma.job.findMany({
        where: { organizationId: orgId, status: OPEN_JOB, ...(custPick.match ? { customerId: custPick.match.id } : {}) },
        include: { customer: { select: { name: true } }, equipment: { select: { name: true } } }, orderBy: { startDate: "asc" }, take: 10,
      });
      if (!jobs.length) return { reply: custPick.match ? `${custPick.match.label} has no open jobs.` : "You have no open jobs.", links: [{ label: "Open Schedule", href: "/schedule" }] };
      return { reply: `Open jobs:\n${jobs.map((j) => `• ${j.title}${j.startDate ? ` – ${describeInstant(j.startDate, env.tz, true)}` : " – no date"}${j.equipment ? `, ${j.equipment.name}` : ""} (${j.status})`).join("\n")}`, links: [{ label: "Open Schedule", href: "/schedule" }] };
    }
    case "find_equipment":
    default: {
      if (!recs.equipment.length) return { reply: "You don't have any machines saved yet.", links: [{ label: "Open Equipment", href: "/equipment" }] };
      return { reply: `Your machines:\n${recs.equipment.map((e) => `• ${equipmentLabel(e)}: ${e.status}${e.hourMeter != null ? `, ${fmtNum(e.hourMeter)} h` : ""}`).join("\n")}`, links: [{ label: "Open Equipment", href: "/equipment" }] };
    }
  }
}

async function outstandingInvoices(orgId: string) {
  const [invoices, drafts] = await Promise.all([
    prisma.invoice.findMany({ where: { organizationId: orgId, status: { notIn: ["Paid", "Void", "Draft"] } }, include: { customer: { select: { name: true } } } }),
    prisma.invoice.count({ where: { organizationId: orgId, status: "Draft" } }),
  ]);
  const rows = invoices
    .map((i) => ({ number: i.number, customer: i.customer.name, status: i.status, balance: round2(Math.max(0, i.total - i.amountPaid)) }))
    .filter((i) => i.balance > 0)
    .sort((a, b) => b.balance - a.balance);
  return { invoices: rows, total: round2(rows.reduce((s, i) => s + i.balance, 0)), overdue: rows.filter((r) => r.status === "Overdue").length, drafts };
}

async function maintenanceDue(orgId: string) {
  const equipment = await prisma.equipment.findMany({
    where: { organizationId: orgId },
    include: { maintenanceRecords: { orderBy: { serviceDate: "desc" }, take: 1, select: { serviceDate: true, hourMeterAtService: true, nextServiceHours: true, nextServiceDate: true } } },
  });
  return equipment
    .map((e) => {
      const status = computeServiceStatus(e);
      const rec = e.maintenanceRecords[0];
      const nextDate = rec?.nextServiceDate ?? e.nextMaintenanceDue;
      const nextHours = rec?.nextServiceHours ?? (e.maintenanceIntervalHours && e.hourMeter ? e.hourMeter + e.maintenanceIntervalHours : null);
      const detail = [nextDate ? `date ${new Date(nextDate).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}` : null, nextHours != null ? `at ${fmtNum(nextHours)} h (now ${fmtNum(e.hourMeter ?? 0)} h)` : null].filter(Boolean).join(", ");
      return { name: equipmentLabel(e), status, detail };
    })
    .filter((e) => e.status === "Overdue" || e.status === "Due soon");
}

// ---------- fixed replies ----------

function helpReply(): AgentReply {
  return {
    reply: "I work from your own customers, machines and saved rates, and I always show you a preview before saving anything. I can:\n• book, move or finish jobs\n• draft quotes and invoices\n• add customers and employees (with what you charge and pay them)\n• answer questions: what's on, who owes you, overdue invoices, contact details, hour meters, availability, service due, and how the month is going\n\nI don't send emails, record payments or delete anything.",
    options: [
      { label: "What's on today?", message: "What's on today?" },
      { label: "Who owes me money?", message: "Who owes me money?" },
      { label: "Which machines need service?", message: "Which equipment needs service?" },
    ],
  };
}

function unknownReply(): AgentReply {
  return fallbackReply();
}

function dayOptions(): Option[] {
  return [{ label: "Today", choice: { field: "day", id: "today" } }, { label: "Tomorrow", choice: { field: "day", id: "tomorrow" } }];
}

// ---------- small helpers ----------

function stripScratch(d: Draft): Draft {
  const out: any = {};
  for (const [k, v] of Object.entries(d)) if (!k.startsWith("_") && v !== undefined) out[k] = v;
  return out;
}
function round2(n: number) { return Math.round(n * 100) / 100; }
function fmtNum(n: number) { return new Intl.NumberFormat("en-CA", { maximumFractionDigits: 1 }).format(n); }
function taxLabel(rate: number) { return rate ? `Tax (${+(rate * 100).toFixed(3)}%)` : "Tax"; }
function sameDay(a: LocalDay, b: LocalDay) { return a.y === b.y && a.m === b.m && a.d === b.d; }
function clockOf(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(date);
  const h = Number(f.find((p) => p.type === "hour")?.value || 0) % 24;
  const m = Number(f.find((p) => p.type === "minute")?.value || 0);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function clockLabel(date: Date, tz: string) {
  const c = clockOf(date, tz);
  return c === "00:00" ? "" : `${formatClock(c)} – `;
}
function describeInstant(date: Date, tz: string, short = false, timeSet = true) {
  const day = formatDay(localDayOf(date, tz));
  const c = clockOf(date, tz);
  const dayText = short ? day.replace(/, \d{4}$/, "") : day;
  return timeSet && c !== "00:00" ? `${dayText} at ${formatClock(c)}` : dayText;
}
