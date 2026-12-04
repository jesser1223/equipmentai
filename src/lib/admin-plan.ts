import { daysRemaining } from "@/lib/trial";
import { billingAccess } from "@/lib/entitlement";

const DAY = 24 * 60 * 60 * 1000;

export type PlanOrg = {
  status: string;
  subscriptionStatus: string | null;
  stripeSubscriptionId: string | null;
  trialStart: Date | null;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  graceUntil: Date | null;
};

const LABELS: Record<string, string> = {
  trialing: "Free trial",
  active: "Paying",
  past_due: "Payment overdue",
  unpaid: "Payment overdue",
  canceled: "Cancelled",
  incomplete: "Payment incomplete",
  incomplete_expired: "Payment incomplete",
};

/** True when Stripe bills this company, so its dates must be changed in Stripe, not here. */
export function billedByStripe(org: Pick<PlanOrg, "stripeSubscriptionId" | "subscriptionStatus">) {
  return !!org.stripeSubscriptionId && ["active", "past_due", "unpaid", "incomplete"].includes(org.subscriptionStatus || "");
}

/** Plain summary of a company's plan for the owner's admin page. */
export function planSummary(org: PlanOrg, now = new Date()) {
  const access = billingAccess(org);
  let endsAt: Date | null = null;
  if (org.subscriptionStatus === "trialing") endsAt = org.trialEnd;
  else if (org.subscriptionStatus === "past_due") endsAt = org.graceUntil;
  else if (org.currentPeriodEnd) endsAt = org.currentPeriodEnd;
  return {
    planLabel: org.subscriptionStatus ? LABELS[org.subscriptionStatus] || org.subscriptionStatus : "No plan yet",
    hasAccess: access.allowed,
    accessNote: access.message,
    endsAt: endsAt ? endsAt.toISOString() : null,
    daysLeft: endsAt ? daysRemaining(endsAt, now) : null,
    renews: org.subscriptionStatus === "active" && !org.cancelAtPeriodEnd,
    editable: !billedByStripe(org),
  };
}

/** The database changes for giving a company access until a given date (or ending it now). */
export function accessUntilUpdate(org: Pick<PlanOrg, "trialStart">, end: Date, now = new Date()) {
  return {
    subscriptionStatus: "trialing",
    trialStart: org.trialStart && org.trialStart < end ? org.trialStart : now,
    trialEnd: end,
    trialUsed: true,
    // Re-arm the trial reminder emails so they fit the new end date.
    trialReminder20At: null,
    trialReminder27At: null,
    trialReminder30At: null,
  };
}

/** New end date when adding days: counted from the current end if it's still in the future, otherwise from today. */
export function addDays(currentEnd: Date | null, days: number, now = new Date()) {
  const from = currentEnd && currentEnd > now ? currentEnd : now;
  return new Date(from.getTime() + days * DAY);
}
