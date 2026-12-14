/**
 * The "Get set up" guide: which steps a company has really finished, what's still missing, and where to go next.
 * Pure rules (tested in setup.check.ts); the numbers come from /api/setup-status and never count sample data.
 */

export type SetupStatus = {
  company: { name: boolean; address: boolean; phone: boolean; email: boolean; logo: boolean; gstNumber: boolean; paymentTerms: boolean; taxRate: number };
  machines: { count: number; missingRate: { id: string; name: string }[] };
  /** Active employees (not sample data), and how many have been invited to the crew app. */
  crew: { count: number; onApp: number };
  /** One-person outfit: they said "just me" on the guide (kept on this device). */
  crewSkipped?: boolean;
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
  id: "company" | "machines" | "crew" | "customer" | "job" | "invoice";
  title: string;
  done: boolean;
  /** One short line: what to do now, or what's done. */
  detail: string;
  /** What's still missing (company details only). */
  missing?: string[];
  action: SetupLink;
  /** The step can be skipped (crew: a one-person company). */
  skippable?: boolean;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function setupSteps(s: SetupStatus): SetupStep[] {
  const c = s.company;
  const companyMissing = [
    !c.address && "address",
    !c.phone && !c.email && "phone or email",
    !c.gstNumber && "GST/HST number",
    !c.logo && "logo",
  ].filter(Boolean) as string[];
  // Done once customers can tell who sent the invoice and how to reach them. Logo and tax number are recommended, not required.
  const companyDone = !!(c.name && c.address && (c.phone || c.email));
  const taxPct = Math.round(c.taxRate * 1000) / 10;

  const machinesDone = s.machines.count > 0 && s.machines.missingRate.length === 0;
  const unpriced = s.machines.missingRate;
  const jobDone = s.jobs + s.quotes > 0;
  const invoiceDone = s.invoices.issued > 0;

  return [
    {
      id: "company",
      title: "Company details",
      done: companyDone,
      detail: companyDone ? `On every invoice. Tax ${taxPct}%.` : `Shown on every invoice and quote. Tax is set to ${taxPct}%.`,
      missing: companyMissing.length ? companyMissing : undefined,
      action: { label: "Add details", href: "/settings" },
    },
    {
      id: "machines",
      title: "Add machines",
      done: machinesDone,
      detail: machinesDone
        ? `${plural(s.machines.count, "machine")} with rates.`
        : s.machines.count === 0
          ? "Each machine and its hourly rate."
          : unpriced.length === 1 ? `${unpriced[0].name} needs an hourly rate.` : `${unpriced.length} machines need an hourly rate.`,
      action: s.machines.count > 0 && unpriced[0]
        ? { label: "Set the rate", href: `/equipment/${unpriced[0].id}` }
        : { label: "Add a machine", href: "/equipment?new=1" },
    },
    {
      id: "crew",
      title: "Add your crew",
      done: s.crew.count > 0 || !!s.crewSkipped,
      detail: s.crew.count > 0
        ? `${s.crew.count} ${s.crew.count === 1 ? "person" : "people"}${s.crew.onApp ? `, ${s.crew.onApp} invited to the crew app` : ""}.`
        : s.crewSkipped
          ? "Just you for now."
          : "What you bill and pay per hour. They can log hours on their phone.",
      action: { label: "Add someone", href: "/employees?new=1" },
      skippable: s.crew.count === 0,
    },
    {
      id: "customer",
      title: "Add a customer",
      done: s.customers > 0,
      detail: s.customers > 0 ? `${plural(s.customers, "customer")} saved.` : "Who you quote, book and bill.",
      action: { label: "Add a customer", href: "/customers?new=1" },
    },
    {
      id: "job",
      title: "Book a job",
      done: jobDone,
      detail: jobDone
        ? [s.jobs && plural(s.jobs, "job"), s.quotes && plural(s.quotes, "quote")].filter(Boolean).join(", ") + "."
        : s.customers === 0 ? "Add a customer first." : "On the schedule, or ask the assistant.",
      action: s.customers === 0 ? { label: "Add a customer first", href: "/customers?new=1" } : { label: "Book a job", href: "/schedule?new=1" },
    },
    {
      id: "invoice",
      title: "Send an invoice",
      done: invoiceDone,
      detail: invoiceDone
        ? `${plural(s.invoices.issued, "invoice")} sent.`
        : s.invoices.drafts > 0
          ? `${plural(s.invoices.drafts, "draft")} ready to check and send.`
          : s.finishedNotInvoiced > 0
            ? `${plural(s.finishedNotInvoiced, "finished job")} ready to bill.`
            : "Finish a job and the invoice fills itself in.",
      action: s.invoices.drafts > 0 || s.finishedNotInvoiced > 0
        ? { label: s.invoices.drafts > 0 ? "Review draft" : "Bill a job", href: "/invoices" }
        : { label: s.openJobs > 0 ? "Finish a job" : "Open schedule", href: "/schedule" },
    },
  ];
}

/** The step to highlight: the first one that isn't done. */
export function nextStep(steps: SetupStep[]) {
  return steps.find((s) => !s.done) || null;
}
