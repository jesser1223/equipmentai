// Pure helpers for the built-in assistant: matching words to the company's own
// records, and reading dates, times and hours. No database access here, so this
// file can be checked with plain scripts (see assistant-nlu.check.ts).
import { levenshtein, normalize } from "./assistant";

export type Candidate = { id: string; label: string; aliases: string[] };
export type Mention = { id: string; label: string; score: number };
export type LocalDay = { y: number; m: number; d: number };

// Words that appear in many business names or in ordinary requests and so
// should never, on their own, decide which record someone means.
const GENERIC = new Set([
  "the", "and", "for", "with", "inc", "ltd", "llc", "corp", "co", "company", "group", "services", "service",
  "construction", "contracting", "contractors", "contractor", "excavating", "excavation", "paving", "landscaping",
  "enterprises", "holdings", "industries", "solutions", "job", "jobs", "work", "machine", "machines", "equipment",
  "unit", "quote", "invoice", "customer", "client", "hours", "hour", "today", "tomorrow", "book", "new", "add",
  "site", "project", "general", "mr", "mrs", "ms",
]);

function words(text: string) {
  return normalize(text).replace(/[^a-z0-9.\- ]/g, " ").split(/\s+/).map((w) => w.replace(/^[.\-]+|[.\-]+$/g, "")).filter(Boolean);
}

function significant(token: string) {
  if (GENERIC.has(token)) return false;
  if (/\d/.test(token)) return token.length >= 2;
  return token.length >= 3;
}

function phraseIn(text: string, phrase: string) {
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(text);
}

const SYNONYMS: [RegExp, string][] = [
  [/\bcat\b/, "caterpillar"], [/\b(jd|deere)\b/, "john deere"], [/\bbobcat\b/, "skid steer"], [/\bskidsteer\b/, "skid steer"],
  [/\bdozer\b/, "bulldozer"], [/\bbulldozer\b/, "dozer"],
];

/** Score how strongly a message refers to each record. Higher is stronger; 0 means not mentioned. */

export function findMentions(message: string, candidates: Candidate[]): Mention[] {
  let text = words(message).join(" ");
  // Add common trade nicknames so "the cat" can find a Caterpillar, without replacing the user's words.
  const extra = SYNONYMS.filter(([re]) => re.test(text)).map(([, word]) => word);
  if (extra.length) text = `${text} ${extra.join(" ")}`;
  const tokens = new Set(text.split(" "));
  const results: Mention[] = [];
  for (const c of candidates) {
    let best = 0;
    for (const raw of c.aliases) {
      if (!raw) continue;
      const alias = words(raw).join(" ");
      if (!alias) continue;
      const aliasTokens = alias.split(" ").filter(significant);
      if (phraseIn(text, alias) && aliasTokens.length > 0) {
        best = Math.max(best, 1 + Math.min(alias.length, 40) / 100);
        continue;
      }
      if (!aliasTokens.length) continue;
      let exact = 0;
      let fuzzy = 0;
      for (const t of aliasTokens) {
        if (tokens.has(t)) exact++;
        else if (t.length >= 5 && [...tokens].some((w) => w.length >= 4 && levenshtein(w, t) <= (t.length >= 8 ? 2 : 1))) fuzzy++;
      }
      const matched = exact + fuzzy;
      if (!matched) continue;
      const all = matched === aliasTokens.length;
      const score = (all ? 0.9 : 0.6 + 0.2 * (matched / aliasTokens.length)) - fuzzy * 0.05;
      best = Math.max(best, score);
    }
    if (best >= 0.55) results.push({ id: c.id, label: c.label, score: best });
  }
  return results.sort((a, b) => b.score - a.score);
}

/** One clear winner, several close matches, or nothing. */
export function pickMention(mentions: Mention[]): { match?: Mention; ambiguous?: Mention[] } {
  if (!mentions.length) return {};
  const [top, ...rest] = mentions;
  const close = rest.filter((m) => top.score - m.score < 0.08);
  if (close.length) return { ambiguous: [top, ...close].slice(0, 6) };
  return { match: top };
}

// ---------- names typed by the user (for new customers, or "not found" replies) ----------

function tidyName(value: string) {
  const cleaned = value
    .replace(/\s+(for|with|using|on|at|tomorrow|today|next|this|in|to|who|whose|phone|email|tel|cell)\b.*$/i, "")
    .replace(/[.,;:!?]+$/, "")
    .trim();
  if (!cleaned) return null;
  // Keep the user's capitals; only fix an all-lower-case name.
  return cleaned === cleaned.toLowerCase() ? cleaned.replace(/\b([a-z])/g, (c) => c.toUpperCase()) : cleaned;
}

/** Name after "add customer", "new client", etc. Case is kept from the original message. */
export function newCustomerName(raw: string) {
  // Contact details are read separately; keep them out of the name.
  raw = raw.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, " ").replace(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, " ").replace(/[,\s]+$/, "");
  const m = raw.match(/\b(?:add|create|new|make)\s+(?:a\s+)?(?:new\s+)?(?:customer|client)\s*(?:called|named|:)?\s+(.+)$/i)
    || raw.match(/\b(?:customer|client)\s+(?:called|named)\s+(.+)$/i);
  return m ? tidyName(m[1]) : null;
}

/** A name the user typed after "for", used only to say "I couldn't find X" - never saved. */
export function mentionedName(raw: string) {
  const m = raw.match(/\bfor\s+(?!\d)([A-Za-z][\w'&.\- ]{1,40})/i)
    || raw.match(/\b(?:book|quote|estimate|bill|invoice)\s+(?!for\b)([A-Za-z][\w'&.\- ]{1,40})/i)
    || raw.match(/\bput\s+([A-Za-z][\w'&.\-]+)\s+down/i);
  if (!m) return null;
  const name = tidyName(m[1].replace(/^(a|an|the|some|my)\s+/i, "").replace(/\s+\d.*$/, ""));
  if (!name || /^(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|this|job|work|quote|in|them|him|her|it)\b/i.test(name)) return null;
  return name;
}

export function extractEmail(raw: string) {
  return raw.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] || null;
}

export function extractPhone(raw: string) {
  const m = raw.match(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
  return m ? m[0].trim() : null;
}

// ---------- numbers ----------

/** Hours of work, e.g. "8 hours", "6.5 hrs", "worked 7". First value = machine, second = attachment. */
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, eighteen: 18, twenty: 20,
  thirty: 30, forty: 40, fifty: 50,
};

/** "two and a half hours" → "2.5 hours", "an hour" → "1 hour", "a couple hours" → "2 hours". */
export function numbersFromWords(text: string) {
  let t = text.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|eighteen|twenty|thirty|forty|fifty)\b/g, (w) => String(NUMBER_WORDS[w]));
  t = t.replace(/\b(\d+)\s+and\s+a\s+half\b/g, (_, d) => String(Number(d) + 0.5));
  t = t.replace(/\b(\d+)\s+and\s+a\s+quarter\b/g, (_, d) => String(Number(d) + 0.25));
  t = t.replace(/\bhalf\s+(an?\s+)?(hour|hr)\b/g, "0.5 hour");
  t = t.replace(/\b(an?|one)\s+hour\s+and\s+a\s+half\b/g, "1.5 hours");
  t = t.replace(/\ba\s+couple(\s+of)?\s+(hours?|hrs?)\b/g, "2 hours");
  t = t.replace(/\ban?\s+(hour|hr)\b/g, "1 hour");
  return t;
}

export function extractHourValues(raw: string) {
  const text = numbersFromWords(normalize(raw));
  const values = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/g)].map((m) => Number(m[1]));
  if (!values.length) {
    const worked = text.match(/\bworked\s+(\d+(?:\.\d+)?)\b/);
    if (worked) values.push(Number(worked[1]));
  }
  return values.filter((n) => n > 0 && n <= 2000);
}

/** A reply that is just a number: "2", "two", "2.5", "two and a half", "about 3". */
export function extractBareNumber(raw: string) {
  const text = numbersFromWords(normalize(raw)).replace(/^(about|around|maybe|roughly|say|like|just|only)\s+/, "").replace(/[.!?]+$/, "").trim();
  const m = text.match(/^(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const v = Number(m[1]);
  return v > 0 && v <= 2000 ? v : null;
}

// ---------- dates and times in the user's own time zone ----------

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function safeTimeZone(tz: unknown) {
  if (typeof tz !== "string" || !tz) return "America/Toronto";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return tz;
  } catch {
    return "America/Toronto";
  }
}

function partsIn(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
  });
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(date)) if (part.type !== "literal") p[part.type] = Number(part.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, mi: p.minute };
}

export function todayIn(tz: string, now = new Date()): LocalDay {
  const { y, m, d } = partsIn(now, tz);
  return { y, m, d };
}

function addDaysTo(day: LocalDay, n: number): LocalDay {
  const t = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function weekdayOf(day: LocalDay) {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();
}

/** The real instant for a wall-clock time in a time zone. */
export function zonedTime(day: LocalDay, time: string | null, tz: string) {
  const [h, mi] = (time || "00:00").split(":").map(Number);
  const guess = Date.UTC(day.y, day.m - 1, day.d, h, mi);
  const offsetAt = (ms: number) => {
    const p = partsIn(new Date(ms), tz);
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - ms;
  };
  let t = guess - offsetAt(guess);
  const second = guess - offsetAt(t);
  if (second !== t) t = second;
  return new Date(t);
}

export function localDayOf(date: Date, tz: string): LocalDay {
  return todayIn(tz, date);
}

/** Reads "today", "tomorrow", "friday", "next tuesday", "in 3 days", "dec 10", "10th of december", "2026-12-10". */
export function extractDay(raw: string, tz: string, now = new Date()): LocalDay | null {
  const text = normalize(raw);
  const today = todayIn(tz, now);
  if (/\bday after tomorrow\b/.test(text)) return addDaysTo(today, 2);
  if (/\btoday\b|\btonight\b|\bthis (morning|afternoon|evening)\b/.test(text)) return today;
  if (/\btomorrow\b/.test(text)) return addDaysTo(today, 1);
  const inDays = text.match(/\bin (\d+) days?\b/);
  if (inDays) return addDaysTo(today, Number(inDays[1]));
  const inWeeks = text.match(/\bin (\d+) weeks?\b/);
  if (inWeeks) return addDaysTo(today, Number(inWeeks[1]) * 7);
  if (/\bnext week\b/.test(text)) return addDaysTo(today, ((1 - weekdayOf(today) + 7) % 7) || 7);
  const iso = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) return { y: Number(iso[1]), m: Number(iso[2]), d: Number(iso[3]) };
  const monthFirst = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  const dayFirst = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  if (monthFirst || dayFirst) {
    const month = MONTHS.indexOf((monthFirst ? monthFirst[1] : dayFirst![2]).slice(0, 3)) + 1;
    const d = Number(monthFirst ? monthFirst[2] : dayFirst![1]);
    if (d >= 1 && d <= 31) {
      let y = today.y;
      if (month < today.m || (month === today.m && d < today.d)) y += 1;
      return { y, m: month, d };
    }
  }
  const wd = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}\\b|\\b${w.slice(0, 3)}\\b`).test(text));
  if (wd >= 0) {
    let delta = (wd - weekdayOf(today) + 7) % 7;
    if (delta === 0) delta = 7;
    // "Friday" and "next Friday" both mean the coming Friday; the confirmation card shows the exact date.
    return addDaysTo(today, delta);
  }
  return null;
}

/** Reads "at 8", "8am", "7:30", "1 pm", "noon", "morning". Ignores "8 hours". Returns "HH:MM". */
export function extractClock(raw: string, { bareNumber = false } = {}) {
  const text = normalize(raw);
  const withMeridiem = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/);
  const withColon = text.match(/\b(\d{1,2}):(\d{2})\b/);
  const withAt = text.match(/\b(?:at|by|around|start(?:ing)?(?: at)?)\s+(\d{1,2})(?::(\d{2}))?\b(?!\s*(?:hours?|hrs?|h\b|days?|%|\$))/);
  const bare = bareNumber ? text.match(/^(\d{1,2})(?::(\d{2}))?$/) : null;
  const m = withMeridiem || withColon || withAt || bare;
  if (m) {
    let hour = Number(m[1]);
    const minute = Number(m[2] || 0);
    const mer = withMeridiem ? withMeridiem[3][0] : null;
    if (hour > 23 || minute > 59) return null;
    if (mer === "p" && hour < 12) hour += 12;
    if (mer === "a" && hour === 12) hour = 0;
    // Construction days start early: "at 6" means 6 am, "at 3" means 3 pm.
    if (!mer && hour >= 1 && hour <= 4) hour += 12;
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }
  if (/\bnoon\b/.test(text)) return "12:00";
  if (/\bfirst thing\b|\bmorning\b/.test(text)) return "07:00";
  if (/\bafternoon\b/.test(text)) return "13:00";
  if (/\bevening\b/.test(text)) return "17:00";
  return null;
}

export function formatDay(day: LocalDay) {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function formatClock(time: string | null | undefined) {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatMoney(amount: number, currency = "CAD") {
  try {
    return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(amount || 0);
  } catch {
    return `$${(amount || 0).toFixed(2)}`;
  }
}

// ---------- several machines and attachments in one message ----------

export type ItemKind = "machine" | "attachment";
export type ItemEntry = { kind: ItemKind; id: string; label: string; hours?: number; remove?: boolean };

/**
 * Reads every machine and attachment named in a message, with the hours that go with each.
 * "6 hours on the excavator and 2 hours of the mulcher" → excavator 6, mulcher 2.
 * Hours that aren't next to a name come back in `loose` for the caller to place.
 */
export function readItems(message: string, machines: Candidate[], attachments: Candidate[]) {
  const text = numbersFromWords(normalize(message));
  const clauses = text.split(/\s*(?:,|;|&|\+|\b(?:and|plus|also|then|with|w\/)\b)\s*/).filter((c) => c.trim());
  const entries: ItemEntry[] = [];
  const loose: number[] = [];
  let ambiguous: (Mention & { kind: ItemKind })[] | undefined;
  const removeWords = /\b(without|remove|drop|take off|leave off|delete|minus|no more|get rid of)\b/;
  const removeAllAttachments = /\bno attachments?\b/.test(text) || (removeWords.test(text) && /\battachments\b/.test(text));

  for (const clause of clauses) {
    const m = pickMention(findMentions(clause, machines));
    const a = pickMention(findMentions(clause, attachments));
    const hours = extractHourValues(clause);
    if (!hours.length) {
      const forN = clause.match(/\bfor (\d+(?:\.\d+)?)\b(?!\s*(am|pm|:))/);
      if (forN && (m.match || a.match)) hours.push(Number(forN[1]));
    }
    const remove = removeWords.test(clause) || /^(no|not)\b/.test(clause);
    const picks: ItemEntry[] = [];
    if (m.match && a.match) {
      // One clause naming both: keep both only if they're clearly different words; otherwise the stronger one.
      if (Math.abs(m.match.score - a.match.score) < 0.05) picks.push({ kind: "machine", ...m.match }, { kind: "attachment", ...a.match });
      else picks.push(m.match.score > a.match.score ? { kind: "machine", ...m.match } : { kind: "attachment", ...a.match });
    } else if (m.match) picks.push({ kind: "machine", ...m.match });
    else if (a.match) picks.push({ kind: "attachment", ...a.match });
    else if (m.ambiguous || a.ambiguous) {
      ambiguous = [
        ...(m.ambiguous || []).map((x) => ({ ...x, kind: "machine" as const })),
        ...(a.ambiguous || []).map((x) => ({ ...x, kind: "attachment" as const })),
      ];
    }

    if (!picks.length) {
      if (!remove) loose.push(...hours);
      continue;
    }
    picks.forEach((p, i) => {
      entries.push({ kind: p.kind, id: p.id, label: p.label, hours: remove ? undefined : hours[i] ?? (picks.length === 1 ? undefined : hours[0]), remove: remove || undefined });
    });
    if (!remove && hours.length > picks.length) loose.push(...hours.slice(picks.length));
  }

  const zeroMachine = /\b(0|zero|no)\s+(machine\s+)?(hours?|hrs?)\b/.test(text) || /^(0|zero|none|nothing)[.!]?$/.test(text);
  const only = /\b(just|only)\b/.test(text);
  return { entries, loose, ambiguous, removeAllAttachments, zeroMachine, only };
}
