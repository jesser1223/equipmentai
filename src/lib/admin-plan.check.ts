import { accessUntilUpdate, addDays, billedByStripe, planSummary } from "./admin-plan";
import { extendedTrialEnd } from "./trial";

const DAY = 86400000;
const now = new Date("2026-12-03T12:00:00Z");
const d = (n: number) => new Date(now.getTime() + n * DAY);
let failed = 0;
const ok = (c: boolean, m: string) => { if (!c) { failed++; console.error("FAIL", m); } };

const base = { status: "Approved", stripeSubscriptionId: null, trialStart: d(-5), currentPeriodEnd: null, cancelAtPeriodEnd: false, graceUntil: null };

const t = planSummary({ ...base, subscriptionStatus: "trialing", trialEnd: d(25) }, now);
ok(t.planLabel === "Free trial" && t.daysLeft === 25 && t.editable && t.hasAccess, "trial summary");

const paid = planSummary({ ...base, subscriptionStatus: "active", stripeSubscriptionId: "sub_1", trialEnd: null, currentPeriodEnd: d(12) }, now);
ok(paid.planLabel === "Paying" && paid.daysLeft === 12 && !paid.editable && paid.renews, "paying summary is read-only");

ok(billedByStripe({ stripeSubscriptionId: "sub_1", subscriptionStatus: "canceled" }) === false, "cancelled Stripe customer can be given time");

ok(addDays(d(10), 14, now).getTime() === d(24).getTime(), "add days from future end");
ok(addDays(d(-3), 14, now).getTime() === d(14).getTime(), "add days to expired trial counts from today");
ok(addDays(null, 30, now).getTime() === d(30).getTime(), "add days with no end");

const u = accessUntilUpdate({ trialStart: d(-5) }, d(60), now);
ok(u.subscriptionStatus === "trialing" && u.trialEnd.getTime() === d(60).getTime() && u.trialStart!.getTime() === d(-5).getTime(), "access-until keeps start");
const u2 = accessUntilUpdate({ trialStart: null }, d(60), now);
ok(u2.trialStart!.getTime() === now.getTime(), "access-until sets start when missing");

// An owner-shortened or lengthened trial must not be "upgraded" back to 30 days automatically.
ok(extendedTrialEnd({ subscriptionStatus: "trialing", trialStart: d(-10), trialEnd: now }) === null, "ended-now trial stays ended");
ok(extendedTrialEnd({ subscriptionStatus: "trialing", trialStart: d(-10), trialEnd: d(80) }) === null, "long trial untouched");
ok(extendedTrialEnd({ subscriptionStatus: "trialing", trialStart: d(-10), trialEnd: d(4) }) !== null, "old 14-day trial still upgraded");

if (failed) { console.error(`${failed} admin plan checks failed`); process.exit(1); }
console.log("admin plan checks passed");
