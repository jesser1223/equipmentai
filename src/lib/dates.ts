import { localDayOf, safeTimeZone, zonedTime } from "./assistant-nlu";

/** The cookie the app shell sets with the browser's time zone, so date pickers mean the user's own day. */
export const TZ_COOKIE = "tz";

/** The user's time zone for this request: the browser's, from the cookie, or Toronto when it's missing. */
export function requestTimeZone(req: Request) {
  const cookie = req.headers.get("cookie") || "";
  const match = cookie.match(/(?:^|;\s*)tz=([^;]+)/);
  let tz: string | undefined;
  try {
    tz = match ? decodeURIComponent(match[1]) : undefined;
  } catch {
    tz = undefined;
  }
  return safeTimeZone(tz);
}

/**
 * Turns a date from a form into the moment it should be stored.
 * A plain day ("2026-02-01") becomes midnight of that day in the user's time zone, not midnight in London,
 * which showed as the evening before in Canada. Full timestamps are kept as sent.
 * When `keep` is given and falls on the same day, it is kept, so a time set earlier (by the assistant) survives an edit.
 * Returns null for empty or unreadable values.
 */
export function parseDay(value: unknown, tz: string, keep?: Date | null): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  const text = String(value).trim();
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const day = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
    if (keep && !isNaN(keep.getTime())) {
      const k = localDayOf(keep, tz);
      if (k.y === day.y && k.m === day.m && k.d === day.d) return keep;
    }
    const at = zonedTime(day, null, tz);
    return isNaN(at.getTime()) ? null : at;
  }
  const at = new Date(text);
  return isNaN(at.getTime()) ? null : at;
}
