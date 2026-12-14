/**
 * Everyday questions and small talk the assistant should handle before it tries to read a booking, quote or invoice:
 * greetings, "what's on this week", "who owes me money", "John's phone number", "how did we do this month", and so on.
 * Each answer is read-only. Nothing here saves or changes anything.
 */
import { prisma } from "@/lib/prisma";
import { formatDay, formatMoney, localDayOf, todayIn, zonedTime, type Candidate, type LocalDay, findMentions, pickMention } from "@/lib/assistant-nlu";

export type QuickKind =
  | "greeting" | "thanks" | "goodbye" | "how_are_you" | "help"
  | "jobs_range" | "next_job" | "not_invoiced" | "summary" | "top_customers" | "overdue" | "owed"
  | "list_customers" | "customer_contact" | "hour_meter" | "remove_request" | "send_request" | "payment_request" | "off_topic";

const lower = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim()
  .replace(/\b(wek|weeek|wk)\b/g, "week").replace(/\b(mnth|montth)\b/g, "month").replace(/\b(nxt)\b/g, "next")
  .replace(/\b(invoces|invioces|invocies)\b/g, "invoices").replace(/\b(custmers|cusotmers|customres)\b/g, "customers");

/** "mikes number" / "Sarah's email": drop the possessive so the name matches a customer. */
const withoutPossessive = (s: string) => s.replace(/\b([A-Za-z][a-z]+)'?s\b/g, "$1");

/** A question (not a request phrased as one, like "can you book John?"). */
export function isQuestion(raw: string) {
  const t = lower(raw);
  if (/^(can|could|would|will) (you|u)\b|^please\b|^(what|how) about\b/.test(t)) return false;
  return /\?\s*$/.test(t) || /^(is|are|am|do|does|did|was|were|what|what's|whats|who|who's|when|where|which|how|any|anything|have|has)\b/.test(t);
}

/** Decides whether a message is an everyday question this module answers. Pure, so it can be checked without a database. */
export function classifyQuick(raw: string, opts: { hasDraft?: boolean } = {}): QuickKind | null {
  const t = lower(raw).replace(/[!?.,]+$/g, "").trim();
  if (!t) return null;

  if (/^(hi|hey|hello|hiya|howdy|yo|good (morning|afternoon|evening)|morning|afternoon|evening)( there)?( jarvis| assistant| buddy)?$/.test(t)) return "greeting";
  if (/^(hi|hey|hello)( there)?,? how (are|r) (you|u)( doing| today)?$/.test(t) || /^how('s| is) it going$|^how (are|r) (you|u)( doing| today)?$|^what's up$|^sup$/.test(t)) return "how_are_you";
  if (/^(thanks|thank you|thank u|thx|ty|cheers|great,? thanks|perfect,? thanks|awesome|great|nice|cool|appreciate it)( (so|very) much)?( a lot)?$/.test(t)) return "thanks";
  if (/^(bye|goodbye|see ya|see you|later|that's all|thats all|that's it|thats it|i'm done|im done)$/.test(t)) return "goodbye";
  if (/\b(what can (i|you) (ask|do|say)|what do you do|how do(es)? (this|you) work|what are you able|how can you help|what should i ask|show me what you can do|^help me$|^help$|^commands$)/.test(t)) return "help";

  // Asking to remove something: the assistant can't, so say where to do it rather than pretending.
  if (!opts.hasDraft && /\b(delete|remove|cancel|get rid of|erase)\b.*\b(job|booking|quote|invoice|customer|machine|equipment|payment)s?\b/.test(t)) return "remove_request";

  // Things the assistant doesn't do itself: say where in the app to do them.
  if (/\b(send|email|e-mail|text|mail)\b.*\b(invoice|quote|receipt|estimate)s?\b|\b(invoice|quote|receipt)\b.*\b(send|email|e-mail) (it|them)\b/.test(t)) return "send_request";
  if (!/\b(finish|complete|worked|wrap)\b/.test(t) && /\b(record|log|add|enter|mark|took|received|got)\b.*\b(payments?|paid|cheque|check|e-?transfer|cash)\b|\b(paid (me|us|in full)|has paid|just paid)\b/.test(t)) return "payment_request";

  // A request to do something (book, quote, finish…) is not a question, even if it mentions "next week".
  const doing = /^(please |can you |could you |would you |i need to |i want to |i'd like to |let's |go ahead and )?(book|schedule|quote|estimate|invoice|bill|finish|complete|add|move|reschedule|put|make|create|convert|record)\b/.test(t);
  if (doing) return null;

  if (/\b(overdue|late (invoices|payments|payers)|past due)\b/.test(t)) return "overdue";
  if (/\b(owed|owe me|owes me|owing|money (out|coming)|outstanding|receivables?|unpaid|hasn't paid|hasnt paid|haven't paid|havent paid|who (still )?owes)\b/.test(t)) return "owed";

  if (/\b(not|un|haven't been|havent been|never) ?(been )?invoiced\b|\b(ready|need(s)?|waiting) (to be )?(bill|invoic)|\bnot (yet )?billed\b|\bunbilled\b/.test(t)) return "not_invoiced";
  if (/\b(how (did|are|is) (we|i|business|it) (do|doing|going)|how('s| is) business|revenue|sales|earnings|income|turnover|made this|make this (week|month)|this month'?s? numbers|summary of (the|this) (week|month))\b/.test(t)) return "summary";
  if (/\b(biggest|best|top|largest|most valuable|main) (customer|client)s?\b|\bwho (spends|pays) the most\b/.test(t)) return "top_customers";

  if (/\bnext job\b|\bwhen('s| is| are) .*\b(next|coming|booked|scheduled)\b|\bwhen do (we|i) (go|start|work) (back )?(to|for|at)\b/.test(t)) return "next_job";
  if (/\b(jobs?|booked|bookings?|scheduled|schedule|on|busy|working)\b.*\b(this|next) (week|month)\b|\b(this|next) (week|month)'?s? (jobs|schedule|bookings)\b|\bupcoming jobs\b|\bwhat('s| is) (coming up|upcoming)\b/.test(t)) return "jobs_range";

  if (/\b(show|list|see|view|all|who are)( me)?( all)?( of)? (my |our |the )?(customers|clients)\b|\bcustomer list\b|\bhow many customers\b/.test(t)) return "list_customers";
  if (/\b(phone|number|cell|mobile|email|e-mail|contact|address|reach)\b/.test(t) && !/\b(book|quote|invoice|bill|schedule|add|new|worked)\b/.test(t)) return "customer_contact";
  if (/\b(hour ?meters?|meter readings?|engine hours)\b|\bhow many hours (does|has|is|are|on)\b|\bhours? (does|has) (the |my |our )?[a-z0-9 -]+ (got|have|on it)\b/.test(t)) return "hour_meter";

  if (/\b(weather|forecast|rain|snow|news|joke|stock|bitcoin|recipe|sports|score)\b/.test(t)) return "off_topic";
  return null;
}

type Recs = {
  currency: string;
  customers: { id: string; name: string; company: string | null }[];
  equipment: { id: string; name: string; unitNumber: string; hourMeter: number | null; status: string }[];
  customerCands: Candidate[];
  equipmentCands: Candidate[];
};
type Reply = { reply: string; options?: { label: string; message?: string }[]; links?: { label: string; href: string }[] };
type Env = { orgId: string; tz: string; now?: Date };

const OPEN = { notIn: ["Completed", "Cancelled"] };
const STARTERS = [
  { label: "What's on today?", message: "What's on today?" },
  { label: "Jobs this week", message: "What jobs do I have this week?" },
  { label: "Who owes me money?", message: "Who owes me money?" },
  { label: "Book a job", message: "I need to book a job" },
];

function addDays(day: LocalDay, n: number): LocalDay {
  const d = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}
function weekday(day: LocalDay) {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay(); // 0 = Sunday
}
function shortDay(day: LocalDay) {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}
function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The range a message talks about: this week (Mon–Sun), next week, this month, or next month. */
export function rangeOf(raw: string, tz: string, now = new Date()) {
  const t = lower(raw);
  const today = todayIn(tz, now);
  if (/\bthis month|month\b/.test(t) && !/\bnext month\b/.test(t)) {
    const first = { y: today.y, m: today.m, d: 1 };
    const next = today.m === 12 ? { y: today.y + 1, m: 1, d: 1 } : { y: today.y, m: today.m + 1, d: 1 };
    return { from: first, toExclusive: next, label: "this month" };
  }
  if (/\bnext month\b/.test(t)) {
    const first = today.m === 12 ? { y: today.y + 1, m: 1, d: 1 } : { y: today.y, m: today.m + 1, d: 1 };
    const next = first.m === 12 ? { y: first.y + 1, m: 1, d: 1 } : { y: first.y, m: first.m + 1, d: 1 };
    return { from: first, toExclusive: next, label: "next month" };
  }
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  if (/\bnext week\b/.test(t)) return { from: addDays(monday, 7), toExclusive: addDays(monday, 14), label: "next week" };
  if (/\bupcoming|coming up\b/.test(t)) return { from: today, toExclusive: addDays(today, 14), label: "in the next two weeks" };
  return { from: monday, toExclusive: addDays(monday, 7), label: "this week" };
}

export async function quickAnswer(kind: QuickKind, env: Env, recs: Recs, message: string): Promise<Reply> {
  const money = (n: number) => formatMoney(n, recs.currency);
  const now = env.now || new Date();
  const customerPick = (() => {
    const direct = pickMention(findMentions(message, recs.customerCands));
    return direct.match || direct.ambiguous ? direct : pickMention(findMentions(withoutPossessive(message), recs.customerCands));
  })();
  const machinePick = pickMention(findMentions(message, recs.equipmentCands));

  switch (kind) {
    case "send_request":
      return {
        reply: "I can't send emails myself. To send it, open Invoices (or Quotes), click ⋯ on that row and choose \"Email to customer\". You'll see the message before it goes.",
        links: [{ label: "Open Invoices", href: "/invoices" }, { label: "Open Quotes", href: "/quotes" }],
      };
    case "payment_request":
      return {
        reply: "Payments are recorded on the Invoices page: click \"Record payment\" on the invoice and enter the amount. It updates the balance and can email a receipt.",
        options: [{ label: "Who owes me money?", message: "Who owes me money?" }],
        links: [{ label: "Open Invoices", href: "/invoices" }],
      };
    case "greeting": {
      const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: env.tz, hour: "numeric", hourCycle: "h23" }).format(now));
      const said = lower(message).match(/good (morning|afternoon|evening)/)?.[1];
      const hello = said ? `Good ${said}` : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
      return { reply: `${hello}! What can I help with? I can book and finish jobs, draft quotes and invoices, or tell you what's going on in the business.`, options: STARTERS };
    }
    case "how_are_you":
      return { reply: "Doing well, thanks for asking! Ready when you are. What do you need?", options: STARTERS };
    case "thanks":
      return { reply: "You're welcome! Anything else?", options: STARTERS.slice(0, 3) };
    case "goodbye":
      return { reply: "Sounds good. I'm here whenever you need me." };
    case "off_topic":
      return { reply: "That one's outside what I can see. I only know your EquipmentAI records: jobs, machines, customers, quotes and invoices. Want something from those?", options: STARTERS };
    case "help":
      return {
        reply: [
          "Just talk to me like you'd text the office. For example:",
          "",
          "Getting things done (I always show a preview first):",
          "• \"Book Sarah Thursday at 8 with the digger\"",
          "• \"Quote Mike 5 hours on the excavator\"",
          "• \"Finish the driveway job, we worked 6 hours\"",
          "• \"Invoice the Smith job\" · \"Add a customer named Bob Smith\"",
          "• \"Add employee Mike Doyle, operator, charge $65/hr, pay $32/hr\"",
          "",
          "Questions:",
          "• \"What's on this week?\" · \"Is the excavator free Friday?\"",
          "• \"Who owes me money?\" · \"Any overdue invoices?\"",
          "• \"What's John's phone number?\" · \"How did we do this month?\"",
          "• \"Which jobs haven't been invoiced?\" · \"Which machines need service?\"",
        ].join("\n"),
        options: STARTERS,
      };
    case "remove_request": {
      const t = lower(message);
      const where = /\binvoice|payment/.test(t) ? { label: "Open Invoices", href: "/invoices" }
        : /\bquote/.test(t) ? { label: "Open Quotes", href: "/quotes" }
        : /\bcustomer|client/.test(t) ? { label: "Open Customers", href: "/customers" }
        : /\bmachine|equipment/.test(t) ? { label: "Open Equipment", href: "/equipment" }
        : { label: "Open Schedule", href: "/schedule" };
      return { reply: `I can't delete or cancel things, so nothing has changed. You can do it on the ${where.label.replace("Open ", "")} page: open the ⋯ menu on that row.`, links: [where] };
    }
    case "jobs_range": {
      const r = rangeOf(message, env.tz, now);
      const jobs = await prisma.job.findMany({
        where: {
          organizationId: env.orgId, status: { not: "Cancelled" },
          startDate: { gte: zonedTime(r.from, "00:00", env.tz), lt: zonedTime(r.toExclusive, "00:00", env.tz) },
          ...(customerPick.match ? { customerId: customerPick.match.id } : {}),
        },
        include: { customer: { select: { name: true } }, equipment: { select: { name: true } }, machines: { include: { equipment: { select: { name: true } } } } },
        orderBy: { startDate: "asc" },
        take: 40,
      });
      if (!jobs.length) return { reply: `Nothing booked ${r.label}${customerPick.match ? ` for ${customerPick.match.label}` : ""}.`, options: [{ label: "Book a job", message: "I need to book a job" }], links: [{ label: "Open Schedule", href: "/schedule" }] };
      const lines = jobs.map((j) => {
        const machines = [j.equipment?.name, ...j.machines.map((m) => m.equipment.name)].filter(Boolean).join(" & ");
        return `• ${shortDay(localDayOf(j.startDate!, env.tz))}: ${j.title} – ${j.customer.name}${machines ? `, ${machines}` : ""}${j.status === "Completed" ? " (done)" : ""}`;
      });
      return { reply: `${plural(jobs.length, "job")} ${r.label}:\n${lines.join("\n")}`, links: [{ label: "Open Schedule", href: "/schedule" }] };
    }
    case "next_job": {
      const jobs = await prisma.job.findMany({
        where: {
          organizationId: env.orgId, status: OPEN, startDate: { gte: zonedTime(todayIn(env.tz, now), "00:00", env.tz) },
          ...(customerPick.match ? { customerId: customerPick.match.id } : {}),
          ...(machinePick.match ? { OR: [{ equipmentId: machinePick.match.id }, { machines: { some: { equipmentId: machinePick.match.id } } }] } : {}),
        },
        include: { customer: { select: { name: true } }, equipment: { select: { name: true } } },
        orderBy: { startDate: "asc" },
        take: 3,
      });
      const who = customerPick.match ? ` for ${customerPick.match.label}` : machinePick.match ? ` with the ${machinePick.match.label}` : "";
      if (!jobs.length) return { reply: `No upcoming jobs${who}.`, options: [{ label: "Book a job", message: customerPick.match ? `Book ${customerPick.match.label}` : "I need to book a job" }] };
      const [first, ...more] = jobs;
      const reply = `Next job${who}: ${first.title}${customerPick.match ? "" : ` for ${first.customer.name}`},${formatDay(localDayOf(first.startDate!, env.tz))}${first.equipment ? `, ${first.equipment.name}` : ""}.`
        + (more.length ? `\nAfter that: ${more.map((j) => `${j.title} (${shortDay(localDayOf(j.startDate!, env.tz))})`).join(", ")}.` : "");
      return { reply, links: [{ label: "Open Schedule", href: "/schedule" }] };
    }
    case "not_invoiced": {
      const jobs = await prisma.job.findMany({
        where: { organizationId: env.orgId, status: "Completed", invoice: null },
        include: { customer: { select: { name: true } } },
        orderBy: { completedAt: "desc" },
        take: 15,
      });
      if (!jobs.length) return { reply: "Every finished job has an invoice. Nice and tidy.", links: [{ label: "Open Invoices", href: "/invoices" }] };
      return {
        reply: `${plural(jobs.length, "finished job")} without an invoice yet:\n${jobs.map((j) => `• ${j.title} – ${j.customer.name}${j.completedAt ? ` (finished ${shortDay(localDayOf(j.completedAt, env.tz))})` : ""}`).join("\n")}`,
        options: jobs.slice(0, 3).map((j) => ({ label: `Invoice ${j.title}`, message: `Invoice the ${j.title} job` })),
        links: [{ label: "Open Schedule", href: "/schedule" }],
      };
    }
    case "owed":
    case "overdue": {
      const invoices = await prisma.invoice.findMany({
        where: { organizationId: env.orgId, status: { notIn: ["Paid", "Void", "Draft"] }, ...(customerPick.match ? { customerId: customerPick.match.id } : {}) },
        include: { customer: { select: { name: true } } },
      });
      const rows = invoices
        .map((i) => ({ number: i.number, customer: i.customer.name, balance: Math.max(0, i.total - i.amountPaid), overdue: i.status === "Overdue" || (!!i.dueDate && i.dueDate < now), due: i.dueDate }))
        .filter((i) => i.balance > 0.004)
        .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.balance - a.balance);
      const list = kind === "overdue" ? rows.filter((r) => r.overdue) : rows;
      const total = list.reduce((s, r) => s + r.balance, 0);
      const drafts = await prisma.invoice.count({ where: { organizationId: env.orgId, status: "Draft" } });
      const draftNote = drafts ? `\n\n${plural(drafts, "draft invoice")} ${drafts === 1 ? "hasn't" : "haven't"} been sent yet, so ${drafts === 1 ? "it isn't" : "they aren't"} counted.` : "";
      if (!list.length) {
        return {
          reply: (kind === "overdue" ? "Nothing overdue." : `Nobody owes you anything${customerPick.match ? ` from ${customerPick.match.label}` : ""} right now.`) + draftNote,
          links: [{ label: "Open Invoices", href: "/invoices" }],
        };
      }
      const lines = list.slice(0, 10).map((r) => `• ${r.customer}: ${money(r.balance)} (${r.number}${r.overdue ? ", overdue" : r.due ? `, due ${shortDay(localDayOf(r.due, env.tz))}` : ""})`);
      const head = kind === "overdue" ? `${plural(list.length, "overdue invoice")}, ${money(total)} in total:` : `You're owed ${money(total)} across ${plural(list.length, "invoice")}:`;
      return { reply: `${head}\n${lines.join("\n")}${list.length > 10 ? `\n…and ${list.length - 10} more.` : ""}${draftNote}`, links: [{ label: "Open Invoices", href: "/invoices" }] };
    }
    case "summary": {
      const r = /\bweek\b/.test(lower(message)) ? rangeOf("this week", env.tz, now) : /\blast month\b/.test(lower(message))
        ? (() => { const t = todayIn(env.tz, now); const from = t.m === 1 ? { y: t.y - 1, m: 12, d: 1 } : { y: t.y, m: t.m - 1, d: 1 }; return { from, toExclusive: { y: t.y, m: t.m, d: 1 }, label: "last month" }; })()
        : rangeOf("this month", env.tz, now);
      const gte = zonedTime(r.from, "00:00", env.tz);
      const lt = zonedTime(r.toExclusive, "00:00", env.tz);
      const [invoiced, paid, done, booked, drafts] = await Promise.all([
        prisma.invoice.aggregate({ where: { organizationId: env.orgId, status: { notIn: ["Draft", "Void"] }, issueDate: { gte, lt } }, _sum: { total: true }, _count: true }),
        prisma.payment.aggregate({ where: { invoice: { organizationId: env.orgId }, paidAt: { gte, lt } }, _sum: { amount: true } }),
        prisma.job.findMany({ where: { organizationId: env.orgId, status: "Completed", completedAt: { gte, lt } }, select: { actualHours: true, machines: { select: { hours: true } } } }),
        prisma.job.count({ where: { organizationId: env.orgId, status: { not: "Cancelled" }, startDate: { gte, lt } } }),
        prisma.invoice.aggregate({ where: { organizationId: env.orgId, status: "Draft" }, _sum: { total: true }, _count: true }),
      ]);
      const hours = done.reduce((s, j) => s + (j.actualHours || 0) + j.machines.reduce((x, m) => x + (m.hours || 0), 0), 0);
      return {
        reply: [
          `Here's ${r.label}:`,
          `• Invoiced: ${money(invoiced._sum.total || 0)} (${plural(invoiced._count, "invoice")})`,
          `• Payments received: ${money(paid._sum.amount || 0)}`,
          `• Jobs finished: ${done.length}${hours ? `, ${Math.round(hours * 10) / 10} machine hours` : ""}`,
          `• Jobs on the schedule: ${booked}`,
          ...(drafts._count ? [`\nAlso, ${plural(drafts._count, "draft invoice")} worth ${money(drafts._sum.total || 0)} ${drafts._count === 1 ? "is" : "are"} waiting to be sent.`] : []),
        ].join("\n"),
        options: [{ label: "Who owes me money?", message: "Who owes me money?" }, { label: "Jobs not invoiced", message: "Which jobs haven't been invoiced?" }],
      };
    }
    case "top_customers": {
      const invoices = await prisma.invoice.groupBy({ by: ["customerId"], where: { organizationId: env.orgId, status: { notIn: ["Draft", "Void"] } }, _sum: { total: true }, _count: true, orderBy: { _sum: { total: "desc" } }, take: 5 });
      if (!invoices.length) return { reply: "No invoices sent yet, so there's nothing to rank. Once you've billed some work I can tell you who your biggest customers are." };
      const names = new Map(recs.customers.map((c) => [c.id, c.name]));
      return { reply: `Top customers by amount invoiced:\n${invoices.map((i, n) => `${n + 1}. ${names.get(i.customerId) || "Archived customer"}: ${money(i._sum.total || 0)} (${plural(i._count, "invoice")})`).join("\n")}`, links: [{ label: "Open Customers", href: "/customers" }] };
    }
    case "list_customers": {
      if (!recs.customers.length) return { reply: "You don't have any customers yet. Want to add one? Try \"Add a customer named Bob Smith\".", links: [{ label: "Open Customers", href: "/customers" }] };
      const shown = recs.customers.slice(0, 15).map((c) => `• ${c.name}${c.company ? ` (${c.company})` : ""}`);
      return { reply: `You have ${plural(recs.customers.length, "customer")}:\n${shown.join("\n")}${recs.customers.length > 15 ? `\n…and ${recs.customers.length - 15} more.` : ""}\n\nAsk about any of them, e.g. "What's ${recs.customers[0].name}'s phone number?"`, links: [{ label: "Open Customers", href: "/customers" }] };
    }
    case "customer_contact": {
      const ids = customerPick.match ? [customerPick.match.id] : (customerPick.ambiguous || []).map((m) => m.id);
      if (!ids.length) {
        return {
          reply: recs.customers.length ? "Which customer? Tap one or type their name." : "You don't have any customers saved yet.",
          options: recs.customers.slice(0, 6).map((c) => ({ label: c.name, message: `What's ${c.name}'s contact info?` })),
        };
      }
      const found = await prisma.customer.findMany({ where: { id: { in: ids }, organizationId: env.orgId }, select: { name: true, company: true, phone: true, email: true, address: true } });
      const lines = found.map((c) => {
        const bits = [c.phone ? `Phone: ${c.phone}` : "No phone saved", c.email ? `Email: ${c.email}` : "No email saved", c.address ? `Address: ${c.address}` : null].filter(Boolean);
        return `${c.name}${c.company ? ` (${c.company})` : ""}\n${bits.map((b) => `• ${b}`).join("\n")}`;
      });
      return { reply: lines.join("\n\n"), links: [{ label: "Open Customers", href: "/customers" }] };
    }
    case "hour_meter": {
      const list = machinePick.match ? recs.equipment.filter((e) => e.id === machinePick.match!.id) : recs.equipment;
      if (!list.length) return { reply: "You don't have any machines saved yet.", links: [{ label: "Open Equipment", href: "/equipment" }] };
      const lines = list.map((e) => `• ${e.name}: ${e.hourMeter != null ? `${new Intl.NumberFormat("en-CA", { maximumFractionDigits: 1 }).format(e.hourMeter)} hours` : "no hour meter reading saved"}`);
      return { reply: list.length === 1 ? lines[0].slice(2) + "." : `Hour meters:\n${lines.join("\n")}`, links: [{ label: "Open Equipment", href: "/equipment" }] };
    }
  }
}

/** Suggestions shown when the assistant didn't understand. */
export function fallbackReply(): Reply {
  return {
    reply: "Hmm, I'm not sure what you mean. You can talk to me normally, like \"book Sarah Thursday with the digger\" or \"who owes me money?\". Or tap one of these:",
    options: [...STARTERS, { label: "What else can you do?", message: "What can you do?" }],
  };
}
