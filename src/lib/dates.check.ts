import assert from "node:assert/strict";
import { parseDay, requestTimeZone } from "./dates";

const day = (d: Date | null, tz: string) => d && new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);

// A picked day is that day in the user's zone, not the evening before.
const toronto = parseDay("2026-02-01", "America/Toronto")!;
assert.equal(toronto.toISOString(), "2026-02-01T05:00:00.000Z");
assert.equal(day(toronto, "America/Toronto"), "2026-02-01");
const vancouver = parseDay("2026-07-15", "America/Vancouver")!;
assert.equal(vancouver.toISOString(), "2026-07-15T07:00:00.000Z");
assert.equal(day(vancouver, "America/Vancouver"), "2026-07-15");
assert.equal(day(parseDay("2026-03-08", "America/Halifax"), "America/Halifax"), "2026-03-08");

// Full timestamps pass through; empty or junk is null.
assert.equal(parseDay("2026-02-01T14:30:00.000Z", "America/Toronto")!.toISOString(), "2026-02-01T14:30:00.000Z");
assert.equal(parseDay("", "America/Toronto"), null);
assert.equal(parseDay(null, "America/Toronto"), null);
assert.equal(parseDay("not a date", "America/Toronto"), null);

// An unchanged day keeps the time already set; a new day starts at midnight.
const nineAm = new Date("2026-02-01T14:00:00.000Z"); // 9 a.m. Toronto
assert.equal(parseDay("2026-02-01", "America/Toronto", nineAm), nineAm);
assert.equal(parseDay("2026-02-02", "America/Toronto", nineAm)!.toISOString(), "2026-02-02T05:00:00.000Z");

// Time zone comes from the browser's cookie; Toronto when missing or bad.
const req = (cookie?: string) => new Request("http://x", { headers: cookie ? { cookie } : {} });
assert.equal(requestTimeZone(req("a=1; tz=America%2FEdmonton")), "America/Edmonton");
assert.equal(requestTimeZone(req()), "America/Toronto");
assert.equal(requestTimeZone(req("tz=Not%2FAZone")), "America/Toronto");

console.log("dates checks passed");
