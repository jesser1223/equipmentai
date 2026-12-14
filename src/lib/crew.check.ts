import assert from "node:assert/strict";
import { calculateJobCharges } from "./job-billing";
import { jobProfit, labourCharges, labourCost, readCrewInput, readHours, type CrewMember } from "./crew";

const op: CrewMember = { employeeId: "e1", name: "Mike", title: "Operator", chargeRate: 0, wage: 32, included: true, hours: 8 };
const lab: CrewMember = { employeeId: "e2", name: "Sam", title: "Labourer", chargeRate: 55, wage: 24, included: false, hours: 6 };
const noHours: CrewMember = { employeeId: "e3", name: "Jo", chargeRate: 55, wage: 24, included: false, hours: null };
const noRate: CrewMember = { employeeId: "e4", name: "Al", chargeRate: 0, wage: 24, included: false, hours: 3 };

// The operator is in the machine rate: not billed, but their wage still counts as cost.
const { labour, missing } = labourCharges([op, lab, noHours, noRate]);
assert.deepEqual(labour, [{ name: "Sam", title: "Labourer", rate: 55, hours: 6 }]);
assert.deepEqual(missing, ["Jo's hours", "Al's charge rate"]);
assert.equal(labourCost([op, lab]), 8 * 32 + 6 * 24);

// Labour shows on the invoice as its own line.
const calc = calculateJobCharges({ equipmentName: "CAT 308", equipmentRate: 150, actualHours: 8, labour, fuelCost: 40, taxRate: 0.13 });
assert.equal(calc.lines.length, 3);
assert.equal(calc.lines[1].description, "Sam (Labourer) – labour");
assert.equal(calc.lines[1].amount, 330);
assert.equal(calc.subtotal, 1200 + 330 + 40);
// Profit: billed (before tax) minus wages and fuel.
assert.equal(jobProfit(calc.subtotal, [op, lab], 40), 1570 - (256 + 144) - 40);
assert.equal(jobProfit(0, [op]), null);

// Crew input: unknown people and repeats are dropped.
assert.deepEqual(readCrewInput([{ employeeId: "e1", included: true }, { employeeId: "x" }, { employeeId: "e1" }], new Set(["e1", "e2"])), [{ employeeId: "e1", included: true }]);
assert.equal(readCrewInput(undefined, new Set()), null);

assert.deepEqual(readHours(""), { ok: true, hours: null });
assert.deepEqual(readHours("7.5"), { ok: true, hours: 7.5 });
assert.equal(readHours("-1").ok, false);
assert.equal(readHours("30").ok, false);
assert.equal(readHours("30", 2).ok, true);
console.log("crew checks passed");
