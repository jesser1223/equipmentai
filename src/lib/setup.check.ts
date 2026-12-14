import assert from "node:assert/strict";
import { nextStep, setupSteps, type SetupStatus } from "./setup";

const blank: SetupStatus = {
  company: { name: true, address: false, phone: false, email: false, logo: false, gstNumber: false, paymentTerms: false, taxRate: 0.05 },
  machines: { count: 0, missingRate: [] },
  crew: { count: 0, onApp: 0 },
  customers: 0, jobs: 0, quotes: 0,
  invoices: { issued: 0, drafts: 0 },
  finishedNotInvoiced: 0, openJobs: 0, hasSample: false,
};
const byId = (s: SetupStatus) => Object.fromEntries(setupSteps(s).map((x) => [x.id, x]));

// Brand-new company: nothing done, company details first, missing list shown.
let st = byId(blank);
assert.equal(Object.values(st).filter((x) => x.done).length, 0);
assert.equal(nextStep(setupSteps(blank))?.id, "company");
assert.deepEqual(st.company.missing, ["address", "phone or email", "GST/HST number", "logo"]);
assert.equal(st.machines.action.href, "/equipment?new=1");
assert.equal(st.customer.action.href, "/customers?new=1");
assert.equal(st.job.action.href, "/customers?new=1", "no customers: booking sends you to add one first");

// Company counts as done with name + address + phone or email; logo/GST stay optional.
const co = { ...blank, company: { ...blank.company, address: true, email: true } };
assert.equal(byId(co).company.done, true);
assert.equal(nextStep(setupSteps(co))?.id, "machines");

// A machine without an hourly rate isn't done, and the button goes straight to that machine.
const unpriced = { ...co, machines: { count: 2, missingRate: [{ id: "m1", name: "Kubota" }] } };
st = byId(unpriced);
assert.equal(st.machines.done, false);
assert.equal(st.machines.action.href, "/equipment/m1");
assert.match(st.machines.detail, /Kubota needs an hourly rate/);
const priced = { ...unpriced, machines: { count: 2, missingRate: [] } };
assert.equal(byId(priced).machines.done, true);

// With a customer, booking opens the schedule form and offers the assistant.
const withCust = { ...priced, customers: 1 };
assert.equal(byId(withCust).job.action.href, "/schedule?new=1");


// Invoice step points at the right thing.
assert.equal(byId({ ...withCust, jobs: 1, openJobs: 1 }).invoice.action.label, "Finish a job");
assert.equal(byId({ ...withCust, jobs: 1, finishedNotInvoiced: 1 }).invoice.action.label, "Bill a job");
assert.equal(byId({ ...withCust, jobs: 1, invoices: { issued: 0, drafts: 1 } }).invoice.action.label, "Review draft");
// A draft isn't "sent".
assert.equal(byId({ ...withCust, jobs: 1, invoices: { issued: 0, drafts: 1 } }).invoice.done, false);

// All done.
// Crew: not done with nobody; done with one person, or when a one-person company says "just me".
assert.equal(byId(withCust).crew.done, false);
assert.equal(byId(withCust).crew.action.href, "/employees?new=1");
assert.equal(byId(withCust).crew.skippable, true);
assert.equal(nextStep(setupSteps(priced))?.id, "crew", "crew comes right after machines");
assert.equal(byId({ ...withCust, crewSkipped: true }).crew.done, true);
const crewed = byId({ ...withCust, crew: { count: 3, onApp: 1 } }).crew;
assert.equal(crewed.done, true);
assert.equal(crewed.detail, "3 people, 1 invited to the crew app.");
assert.equal(byId({ ...withCust, crew: { count: 1, onApp: 0 } }).crew.detail, "1 person.");

const all = { ...withCust, crew: { count: 1, onApp: 0 }, jobs: 1, invoices: { issued: 1, drafts: 0 } };
assert.equal(nextStep(setupSteps(all)), null);

console.log("setup guide checks passed");
