import assert from "node:assert/strict";
import { classifyQuick, isQuestion, rangeOf } from "./assistant-answers";

const cases: [string, ReturnType<typeof classifyQuick>, { hasDraft?: boolean }?][] = [
  // small talk
  ["hi", "greeting"], ["Good morning", "greeting"], ["hello there, how are you?", "how_are_you"], ["thanks!", "thanks"],
  ["thank you so much", "thanks"], ["bye", "goodbye"], ["what can I ask you?", "help"], ["how does this work", "help"],
  // questions
  ["what jobs do I have this week?", "jobs_range"], ["whats on this wek", "jobs_range"], ["any jobs next week?", "jobs_range"],
  ["what's coming up", "jobs_range"], ["when is the next job for sarah", "next_job"], ["how much money am I owed", "owed"],
  ["who owes me money", "owed"], ["show me unpaid invoices", "owed"], ["any overdue invoices?", "overdue"],
  ["which jobs are done but not invoiced?", "not_invoiced"], ["which jobs haven't been invoiced?", "not_invoiced"],
  ["how did we do this month", "summary"], ["how are we doing this week", "summary"], ["who is my biggest customer", "top_customers"],
  ["show me my customers", "list_customers"], ["what's John's phone number", "customer_contact"], ["mikes number", "customer_contact"],
  ["how many hours does the excavator have", "hour_meter"], ["how many hours on the fleet truck", "hour_meter"],
  ["what's the weather", "off_topic"],
  // things it can't do itself
  ["cancel my last job", "remove_request"], ["delete the lot clearing job", "remove_request"],
  ["send the invoice to john", "send_request"], ["record a payment from john", "payment_request"], ["john paid in full", "payment_request"],
  // requests and short answers are NOT quick questions: the booking/quote/invoice flows handle them
  ["book sarah next week with the digger", null], ["schedule sarah next week with the digger", null],
  ["can you book john for the excavator next tuesday morning", null], ["quote john 4 hours on the digger", null],
  ["finish the lot clearing job, we worked 6 hours", null], ["we worked 6 hours on the excavator", null],
  ["finish the job, he paid cash", null], ["add a new customer named Bob Smith, phone 705-555-1234", null],
  ["invoice the lot clearing job", null], ["Sarah", null], ["the digger", null], ["thursday", null], ["8", null], ["yes", null],
  ["remove the skid steer", null, { hasDraft: true }], ["cancel", null],
];
let failed = 0;
for (const [text, want, opts] of cases) {
  const got = classifyQuick(text, opts);
  if (got !== want) { failed++; console.error(`✗ "${text}": got ${got}, want ${want}`); }
}
assert.equal(failed, 0, `${failed} quick-question cases failed`);

assert.equal(isQuestion("is the digger free thursday?"), true);
assert.equal(isQuestion("do i have anything booked friday"), true);
assert.equal(isQuestion("can you book john tomorrow?"), false);
assert.equal(isQuestion("what about thursday"), false);
assert.equal(isQuestion("book sarah friday"), false);

// Wednesday Dec 9 2026, Toronto: this week is Mon Dec 7 – Sun Dec 13.
const now = new Date("2026-12-09T17:00:00Z");
assert.deepEqual(rangeOf("this week", "America/Toronto", now).from, { y: 2026, m: 12, d: 7 });
assert.deepEqual(rangeOf("next week", "America/Toronto", now).from, { y: 2026, m: 12, d: 14 });
assert.deepEqual(rangeOf("this month", "America/Toronto", now).toExclusive, { y: 2027, m: 1, d: 1 });

console.log(`assistant quick-answer checks passed (${cases.length} cases)`);
