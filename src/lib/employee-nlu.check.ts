import assert from "node:assert/strict";
import { detectIntent } from "./assistant";
import { employeeQuestion, mergeEmployee, readEmployeeText } from "./employee-nlu";

// Everything in one sentence.
let d = readEmployeeText("Add employee Mike Doyle, operator, charge $65/hr, pay $32/hr, mike@doyle.ca, 705-555-1234");
assert.deepEqual(d, { name: "Mike Doyle", title: "Operator", email: "mike@doyle.ca", phone: "705-555-1234", chargeRate: 65, wage: 32 });
assert.equal(employeeQuestion(d), null);

// Other ways people say it.
d = readEmployeeText("add a new labourer named sam patel, we bill him at 55 an hour and pay him 24");
assert.equal(d.name, "Sam Patel");
assert.equal(d.title, "Labourer");
assert.equal(d.chargeRate, 55);
assert.equal(d.wage, 24);

d = readEmployeeText("Hire Jess Brown as a truck driver, billed $70/hr, wage $30/hr");
assert.equal(d.name, "Jess Brown");
assert.equal(d.title, "Truck Driver");
assert.equal(d.chargeRate, 70);
assert.equal(d.wage, 30);

d = readEmployeeText("New operator Tom Reid, included in the machine rate, pays $34/hr");
assert.equal(d.name, "Tom Reid");
assert.equal(d.included, true);
assert.equal(d.wage, 34);
assert.equal(employeeQuestion(d), null, "in the machine rate: no charge rate needed");

d = readEmployeeText("Add employee Ana Silva, $60 and $28");
assert.equal(d.chargeRate, 60);
assert.equal(d.wage, 28);

// Missing pieces are asked for, one at a time, and short answers fill them in.
d = readEmployeeText("add an employee");
assert.equal(d.name, undefined);
assert.equal(employeeQuestion(d)?.field, "employeeName");
d = mergeEmployee(d, readEmployeeText("Chris Lee", "employeeName"));
assert.equal(d.name, "Chris Lee");
assert.equal(employeeQuestion(d)?.field, "chargeRate");
d = mergeEmployee(d, readEmployeeText("$58", "chargeRate"));
assert.equal(d.chargeRate, 58);
assert.equal(employeeQuestion(d)?.field, "wage");
d = mergeEmployee(d, readEmployeeText("27 an hour", "wage"));
assert.equal(d.wage, 27);
assert.equal(employeeQuestion(d), null);
assert.equal(mergeEmployee({ name: "X", chargeRate: 0 }, readEmployeeText("none", "chargeRate")).chargeRate, 0);
assert.equal(readEmployeeText("none", "chargeRate").chargeRate, 0);

// The phone number is never read as a wage.
d = readEmployeeText("Add employee Pat Kim 705-555-0199 charge 50 pay 25");
assert.equal(d.phone, "705-555-0199");
assert.equal(d.chargeRate, 50);
assert.equal(d.wage, 25);

// The assistant sends these to "add employee", and doesn't mix them up with other requests.
for (const m of ["Add employee Mike Doyle, operator, charge $65/hr, pay $32/hr", "add a new labourer named Sam, bill him 55 an hour", "Hire Jess Brown as a truck driver", "new operator Tom Reid"]) {
  assert.equal(detectIntent(m), "create_employee", m);
}
assert.equal(detectIntent("Add customer Northline"), "create_customer");
assert.equal(detectIntent("what is the excavator rate"), "rates");
assert.equal(detectIntent("Book Sarah Thursday at 8 with the digger"), "create_job");

console.log("employee assistant checks passed");
