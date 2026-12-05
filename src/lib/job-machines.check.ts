import { attachmentMachine, extraMachineCharges, machinesOf, meterAdditions, rateFor, requestedMachineIds } from "./job-machines";
import { calculateJobCharges } from "./job-billing";

let failed = 0;
const ok = (c: boolean, m: string) => { if (!c) { failed++; console.error("FAIL", m); } };

// Machine ids from a request: main first, no blanks or repeats.
ok(JSON.stringify(requestedMachineIds({ equipmentIds: ["a", "", "b", "a"] })) === '["a","b"]', "machine ids cleaned");
ok(JSON.stringify(requestedMachineIds({ equipmentId: "a" })) === '["a"]', "single machine id still works");
ok(requestedMachineIds({}).length === 0, "no machine");

// Every machine on a job with its agreed rate.
const job = {
  equipmentId: "ex", quotedEquipmentRate: 150, actualHours: 6,
  equipment: { id: "ex", name: "Excavator", unitNumber: "E1", hourlyRate: 140, hourMeter: 100 },
  machines: [{ equipmentId: "sk", rate: 95, hours: 4, equipment: { name: "Skid steer", unitNumber: "S1", hourlyRate: 110, hourMeter: 50 } }],
};
const ms = machinesOf(job);
ok(ms.length === 2 && ms[0].primary && ms[0].rate === 150 && ms[1].rate === 95, "booked rates are kept");
ok(JSON.stringify(extraMachineCharges(job)) === JSON.stringify([{ name: "Skid steer", unit: "S1", rate: 95, hours: 4 }]), "extra machine billing line");

const calc = calculateJobCharges({ equipmentName: "Excavator", equipmentRate: 150, actualHours: 6, extraMachines: extraMachineCharges(job), taxRate: 0.05 });
ok(calc.subtotal === 6 * 150 + 4 * 95 && calc.lines.length === 2, "invoice includes both machines");

// Quoted rate beats the saved rate; a machine the quote didn't price uses its saved rate.
const lines = [{ equipmentId: "ex", rate: 160, lineType: "equipment" }, { equipmentId: null, rate: 50, lineType: "attachment" }];
ok(rateFor({ id: "ex", hourlyRate: 140 }, lines) === 160, "quoted rate used");
ok(rateFor({ id: "sk", hourlyRate: 110 }, lines) === 110, "saved rate when not quoted");
ok(rateFor({ id: "sk", hourlyRate: 0 }, null) === null, "no rate is null, never invented");

// Attachment hours land on the machine they were used on.
ok(attachmentMachine("sk", ["ex", "sk"]) === "sk", "attachment's own machine when on the job");
ok(attachmentMachine("other", ["ex", "sk"]) === "ex", "else the main machine");
ok(attachmentMachine("other", []) === "other", "no machine on job: its own machine");

const add = meterAdditions(
  [{ equipmentId: "ex", hours: 6 }, { equipmentId: "sk", hours: 4 }],
  [{ id: "mulcher", hours: 2 }, { id: "bucket", hours: 1 }],
  { mulcher: "sk", bucket: "elsewhere" },
);
ok(add.ex === 7 && add.sk === 6, "hour meters: own hours plus attachments used on each");

if (failed) { console.error(`${failed} job-machines check(s) failed`); process.exit(1); }
console.log("job-machines checks passed");
