/** Money as people read it: $1,234.50. */
export function money(value: number | null | undefined) {
  const n = Number(value) || 0;
  return n.toLocaleString("en-CA", { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** A date the same way everywhere: "Tue, Dec 8" (adds the year when it isn't this year). */
export function shortDate(value: string | Date | null | undefined, weekday = true) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-CA", { ...(weekday ? { weekday: "short" } : {}), month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/** The time of day, or "" for a date-only entry saved at midnight. */
export function timeOfDay(value: string | Date | null | undefined) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime()) || (d.getHours() === 0 && d.getMinutes() === 0)) return "";
  return d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
}

/** "Tue, Dec 8 – Thu, Dec 10", "Tue, Dec 8 at 9:00 a.m.", or "Unscheduled". */
export function dateRange(start: string | Date | null | undefined, end?: string | Date | null) {
  if (!start) return "Unscheduled";
  const time = timeOfDay(start);
  const first = shortDate(start) + (time ? ` at ${time}` : "");
  const last = end ? shortDate(end) : "";
  return last && last !== shortDate(start) ? `${first} – ${last}` : first;
}
