// Run: npx tsx src/lib/assistant-nlu.check.ts
import { extractBareNumber, extractClock, extractDay, extractHourValues, readItems, findMentions, mentionedName, newCustomerName, pickMention, zonedTime } from "./assistant-nlu";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failed += 1;
    console.error(`FAIL ${name}: got ${a}, expected ${e}`);
  }
}

const tz = "America/Edmonton";
// Thursday Dec 3 2026, 8:30 PM in Edmonton = Friday 03:30 UTC. "Tomorrow" must still be Friday Dec 4.
const evening = new Date("2026-12-04T03:30:00Z");
check("today in local zone", extractDay("what's on today", tz, evening), { y: 2026, m: 12, d: 3 });
check("tomorrow in local zone", extractDay("book it tomorrow", tz, evening), { y: 2026, m: 12, d: 4 });
check("weekday", extractDay("make it monday", tz, evening), { y: 2026, m: 12, d: 7 });
check("same weekday means next week", extractDay("thursday", tz, evening), { y: 2026, m: 12, d: 10 });
check("month day", extractDay("on dec 15th", tz, evening), { y: 2026, m: 12, d: 15 });
check("day of month rolls to next year", extractDay("the 2nd of january", tz, evening), { y: 2027, m: 1, d: 2 });
check("iso", extractDay("2027-03-01", tz, evening), { y: 2027, m: 3, d: 1 });
check("in days", extractDay("in 3 days", tz, evening), { y: 2026, m: 12, d: 6 });
check("no date", extractDay("quote smith 8 hours", tz, evening), null);

check("at 8", extractClock("tomorrow at 8"), "08:00");
check("at 2 means afternoon", extractClock("at 2"), "14:00");
check("7:30am", extractClock("start 7:30am"), "07:30");
check("1 pm", extractClock("1 pm"), "13:00");
check("hours are not a time", extractClock("8 hours of excavator work"), null);
check("bare number only when asked", extractClock("8"), null);
check("bare number when asked", extractClock("8", { bareNumber: true }), "08:00");
check("morning", extractClock("tomorrow morning"), "07:00");

check("hours", extractHourValues("8 hours excavator and 4 hrs breaker"), [8, 4]);
check("worked n", extractHourValues("we worked 6"), [6]);
check("decimal", extractHourValues("7.5 hours"), [7.5]);
check("word hours", extractHourValues("and two hours of the mulcher attachment"), [2]);
check("word and a half", extractHourValues("two and a half hours"), [2.5]);
check("an hour", extractHourValues("an hour of the breaker"), [1]);
check("half hour", extractHourValues("half an hour"), [0.5]);
check("couple hours", extractHourValues("a couple hours"), [2]);
check("bare digit", extractBareNumber("2"), 2);
check("bare word", extractBareNumber("two"), 2);
check("bare about", extractBareNumber("about 3.5"), 3.5);
check("bare words half", extractBareNumber("four and a half"), 4.5);
check("not bare", extractBareNumber("the mulcher"), null);

// The saved instant must read back as 7:00 on that day in the user's zone, winter and summer.
const clockIn = (d: Date, zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
for (const zone of ["America/Edmonton", "America/Toronto", "America/Vancouver", "America/Halifax", "America/Regina"]) {
  check(`7am winter ${zone}`, clockIn(zonedTime({ y: 2026, m: 12, d: 4 }, "07:00", zone), zone), "2026-12-04, 07:00");
  check(`7am summer ${zone}`, clockIn(zonedTime({ y: 2026, m: 7, d: 4 }, "07:00", zone), zone), "2026-07-04, 07:00");
}

const customers = [
  { id: "c1", label: "Bob Anderson", aliases: ["Bob Anderson", ""] },
  { id: "c2", label: "Smith Excavating", aliases: ["Smith Excavating", "Smith Excavating Ltd"] },
  { id: "c3", label: "Sarah L.", aliases: ["Sarah L.", "Green Clean"] },
  { id: "c4", label: "Bob Martin", aliases: ["Bob Martin", ""] },
];
check("first name", pickMention(findMentions("Book Sarah tomorrow", customers)).match?.id, "c3");
check("company word", pickMention(findMentions("quote smith 8 hours", customers)).match?.id, "c2");
check("full name beats first name", pickMention(findMentions("finish bob anderson's job", customers)).match?.id, "c1");
check("two Bobs are ambiguous", pickMention(findMentions("book bob tomorrow", customers)).ambiguous?.map((m) => m.id).sort(), ["c1", "c4"]);
check("typo", pickMention(findMentions("invoice andersen", customers)).match?.id, "c1");
check("generic words don't match", findMentions("excavating job tomorrow", customers).length, 0);

const equipment = [
  { id: "e1", label: "CAT 320 (EX-1)", aliases: ["CAT 320", "EX-1", "Excavator", "Caterpillar", "320"] },
  { id: "e2", label: "Bobcat S650 (SK-2)", aliases: ["Bobcat S650", "SK-2", "Skid Steer", "Bobcat", "S650"] },
  { id: "e3", label: "Digger (DIG-301)", aliases: ["Digger", "DIG-301", "Machine"] },
];
check("category", pickMention(findMentions("with the excavator", equipment)).match?.id, "e1");
check("nickname", pickMention(findMentions("use the cat", equipment)).match?.id, "e1");
check("unit number", pickMention(findMentions("on sk-2", equipment)).match?.id, "e2");
check("name", pickMention(findMentions("rate on the digger", equipment)).match?.id, "e3");
check("generic category ignored", findMentions("which machine is free", equipment).length, 0);

check("new customer keeps capitals", newCustomerName("Add customer McLeod & Sons Paving"), "McLeod & Sons Paving");
check("new customer without phone", newCustomerName("add customer northline paving 403-555-0199"), "Northline Paving");
check("mentioned name", mentionedName("Book Bob Smith tomorrow"), "Bob Smith");
check("mentioned name after quote", mentionedName("Quote Bob Smith 6 hours on the digger"), "Bob Smith");
check("no name in date phrase", mentionedName("book for tomorrow"), null);

// Several machines and attachments in one message
const MACH = [
  { id: "ex", label: "Excavator", aliases: ["Excavator", "CAT-450", "Caterpillar 320"] },
  { id: "sk", label: "Skid Steer", aliases: ["Skid Steer", "SS-1", "Bobcat S650"] },
];
const ATT = [{ id: "mu", label: "Mulcher", aliases: ["Mulcher"] }, { id: "br", label: "Hydraulic breaker", aliases: ["Hydraulic breaker"] }];
const items = (s: string) => readItems(s, MACH, ATT).entries.map((e) => `${e.id}:${e.hours ?? "?"}${e.remove ? ":x" : ""}`).join(" ");
check("two machines", items("quote Bob 6 hours on the excavator and 2 hours on the skid steer"), "ex:6 sk:2");
check("machines and attachment", items("4 hours excavator, 3 hours bobcat and 1 hour of the breaker"), "ex:4 sk:3 br:1");
check("attachment only", items("just the mulcher for 3 hours"), "mu:3");
check("attachment words", items("and two hours of the mulcher attachment"), "mu:2");
check("machine with attachment, no hours", items("quote Bob 3 hours excavator with the mulcher"), "ex:3 mu:?");
check("for N", items("excavator for 5 and skid steer for 2"), "ex:5 sk:2");
check("remove", items("remove the skid steer"), "sk:?:x");
check("loose hours", readItems("we worked 8 hours", MACH, ATT).loose, [8]);
check("zero machine hours", readItems("0 machine hours, 3 hours of the mulcher", MACH, ATT).zeroMachine, true);
check("only flag", readItems("only the mulcher, 2 hours", MACH, ATT).only, true);
check("no attachments", readItems("no attachments", MACH, ATT).removeAllAttachments, true);
check("customer name with and", items("book Smith and Sons tomorrow at 8"), "");

if (failed) {
  console.error(`${failed} assistant language checks failed`);
  process.exit(1);
}
console.log("assistant language checks passed");
