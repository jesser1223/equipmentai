/**
 * The "Get set up" guide: which steps a company has really finished, what's still missing, and where to go next.
 * Pure rules (tested in setup.check.ts); the numbers come from /api/setup-status and never count sample data.
 */

export type SetupStatus = {
  company: { name: boolean; address: boolean; phone: boolean; email: boolean; logo: boolean; gstNumber: boolean; paymentTerms: boolean; taxRate: number };
  machines: { count: number; missingRate: { id: string; name: string }[] };
  customers: number;
  jobs: number;
  quotes: number;
  invoices: { issued: number; drafts: number };
  finishedNotInvoiced: number;
  openJobs: number;
  hasSample: boolean;
};

export type SetupLink = { label: string; href: string };
export type SetupStep = {
  id: "company" | "machines" | "customer" | "job" | "invoice";
  title: string;
  done: boolean;
  /** What to do now (or what was done), in plain words. */
  detail: string;
  /** Small "still missing" list shown under the detail. */
  missing?: string[];
  action: SetupLink;
  alt?: SetupLink;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);

export function setupSteps(s: SetupStatus): SetupStep[] {
  const c = s.company;
  const companyMissing = [
    !c.address && "address",
    !c.phone && !c.email && "phone or email",
    !c.gstNumber && "GST/HST number",
    !c.logo && "logo",
  ].filter(Boolean) as string[];
  // Done once customers can tell who sent the invoice and how to reach them. Logo and tax number are recommended, not required.
  const companyDone = c.name && c.address && (c.phone || c.email);
  const taxPct = Math.round(c.taxRate * 1000) / 10;

  const machinesDone = s.machines.count > 0 && s.machines.missingRate.length === 0;
  const firstUnpriced = s.machines.missingRate[0];

  const jobDone = s.jobs + s.quotes > 0;
  const invoiceDone = s.invoices.issued > 0;

  return [
    {
      id: "company",
      title: "Add your company details",
      done: !!companyDone,
      detail: companyDone
        ? `Shown on your invoices. Tax is set to ${taxPct}%.`
        : `These go at the top of every invoice and quote. Tax is set to ${taxPct}%: change it if you charge HST.`,
      missing: companyMissing.length ? companyMissing : undefined,
      action: { label: companyDone ? "Review settings" : "Add details", href: "/settings" },
    },
    {
      id: "machines",
      title: "Add your machines",
      done: machinesDone,
      detail: machinesDone
        ? `${plural(s.machines.count, "machine")} with rates set.`
        : s.machines.count === 0
          ? "Each machine with its hourly rate. Rates fill in your quotes and invoices."
          : `${list(s.machines.missingRate.map((m) => m.name))} ${s.machines.missingRate.length === 1 ? "has" : "have"} no hourly rate yet, so jobs on ${s.machines.missingRate.length === 1 ? "it" : "them"} can't be billed.`,
      action: s.machines.count === 0 || !firstUnpriced
        ? { label: s.machines.count === 0 ? "Add a machine" : "Add another", href: "/equipment?new=1" }
        : { label: `Set rate for ${firstUnpriced.name}`, href: `/equipment/${firstUnpriced.id}` },
    },
    {
      id: "customer",
      title: "Add a customer",
      done: s.customers > 0,
      detail: s.customers > 0 ? `${plural(s.customers, "customer")} saved.` : "Who you quote, book and bill. Name and email is enough to start.",
      action: { label: s.customers > 0 ? "Add another" : "Add a customer", href: "/customers?new=1" },
    },
    {
      id: "job",
      title: "Book or quote a job",
      done: jobDone,
      detail: jobDone
        ? [s.jobs && plural(s.jobs, "job"), s.quotes && plural(s.quotes, "quote")].filter(Boolean).join(" and ") + " so far."
        : s.customers === 0
          ? "Add a customer first, then book a job or send a quote."
          : "Book it on the schedule, or just tell the assistant: “book Sarah Thursday with the excavator”.",
      action: s.customers === 0 ? { label: "Add a customer first", href: "/customers?new=1" } : { label: "Book a job", href: "/schedule?new=1" },
      alt: s.customers === 0 ? undefined : { label: "Ask the assistant", href: "/assistant" },
    },
    {
      id: "invoice",
      title: "Send your first invoice",
      done: invoiceDone,
      detail: invoiceDone
        ? `${plural(s.invoices.issued, "invoice")} sent.`
        : s.invoices.drafts > 0
          ? `You have ${plural(s.invoices.drafts, "draft invoice")} ready. Check it and click Issue.`
          : s.finishedNotInvoiced > 0
            ? `${plural(s.finishedNotInvoiced, "finished job")} ready to bill.`
            : s.openJobs > 0
              ? "When a job is done, click Finish job and enter the hours. The invoice fills itself in."
              : "Once you've done a job, finish it and the invoice fills itself in.",
      action: s.invoices.drafts > 0 || s.finishedNotInvoiced > 0
        ? { label: s.invoices.drafts > 0 ? "Review draft" : "Bill a job", href: "/invoices" }
        : { label: s.openJobs > 0 ? "Finish a job" : "Open schedule", href: "/schedule" },
    },
  ];
}

/** The step to highlight: the first one that isn't done, unless an earlier one can't be done yet. */
export function nextStep(steps: SetupStep[]) {
  return steps.find((s) => !s.done) || null;
}
