import assert from "node:assert/strict";
import { homeArea, parseAddress } from "./address";

assert.deepEqual(parseAddress("48 Essa Rd, Barrie, ON L4N 3K4"), { street: "48 Essa Rd", city: "Barrie", province: "ON", postalCode: "L4N 3K4", country: "Canada" });
// The form's own saved format.
assert.deepEqual(parseAddress("12 King St, Toronto, ON, M5V 1A1, Canada"), { street: "12 King St", city: "Toronto", province: "ON", postalCode: "M5V 1A1", country: "Canada" });
assert.deepEqual(parseAddress("3320 Line 7 N, Oro-Medonte, Ontario"), { street: "3320 Line 7 N", city: "Oro-Medonte", province: "ON", postalCode: "", country: "Canada" });
assert.equal(parseAddress("5 Main St, Calgary, AB t2p1j9").postalCode, "T2P 1J9");
assert.deepEqual(parseAddress(""), { street: "", city: "", province: "", postalCode: "", country: "" });
assert.equal(parseAddress("Lot 4 behind the arena").street, "Lot 4 behind the arena");
assert.deepEqual(homeArea("100 Bayfield St, Barrie, ON L4M 3B4"), { city: "Barrie", province: "ON", country: "Canada" });
assert.deepEqual(homeArea("Barrie, ON"), { city: "Barrie", province: "ON", country: "Canada" });
assert.deepEqual(homeArea(null), { city: "", province: "", country: "Canada" });
console.log("address checks passed");
