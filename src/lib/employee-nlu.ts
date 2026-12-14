/**
 * Reads a new employee out of a plain sentence for the assistant, e.g.
 * "Add employee Mike Doyle, operator, charge $65/hr, pay $32/hr, mike@doyle.ca, 705-555-1234, included in machine rate".
 * Pure rules (tested in employee-nlu.check.ts). Anything not said is left undefined so the assistant can ask.
 */

export type EmployeeDraft = {
  name?: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  chargeRate?: number;
  wage?: number;
  included?: boolean;
};

const ROLES = ["truck driver", "operator", "labourer", "laborer", "driver", "foreman", "mechanic", "helper", "apprentice", "supervisor", "groundsman", "swamper", "estimator"];
const ROLE_RE = new RegExp(`\\b(${ROLES.join("|")})s?\\b`, "i");
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE_RE = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;

const CHARGE_WORDS = /\b(charge|charged|charging|bill|billed|billing|billable|customer|customers|client|sell|rate to)\b/i;
const WAGE_WORDS = /\b(pay|pays|paid|paying|wage|wages|earns?|makes?|cost|costs|salary|i pay|we pay)\b/i;

function cap(s: string) {
  return s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

/** The person's name: after "add employee", "new operator named", "hire", etc., up to the first comma or detail. */
export function employeeName(raw: string): string | null {
  const cleaned = raw.replace(EMAIL_RE, " ").replace(PHONE_RE, " ");
  const role = `(?:employee|staff(?: member)?|worker|crew(?: member)?|team member|person|guy|${ROLES.join("|")})`;
  const m = cleaned.match(new RegExp(`\\b(?:add|create|new|hire|hired|put on)\\s+(?:a\\s+|an\\s+)?(?:new\\s+)?${role}s?\\s*(?:called|named|:|,)?\\s+([A-Za-z][A-Za-z'.\\-]*(?:\\s+[A-Za-z][A-Za-z'.\\-]*){0,3})`, "i"))
    || cleaned.match(new RegExp(`\\b(?:[Aa]dd|[Hh]ire)\\s+([A-Z][a-z'.\\-]+(?:\\s+[A-Z][a-z'.\\-]+){0,2})\\s+(?:as\\s+(?:a|an|our)\\s+|to\\s+(?:the|my|our)\\s+(?:crew|team|employees))`))
    || cleaned.match(new RegExp(`\\b(?:called|named)\\s+([A-Za-z][A-Za-z'.\\-]*(?:\\s+[A-Za-z][A-Za-z'.\\-]*){0,3})`, "i"));
  if (!m) return null;
  // Stop at words that start the details ("Mike Doyle as an operator at $60").
  const stop = new RegExp(`\\s+(?:as|at|for|with|who|that|and|charge|charged|bill|billed|pay|paid|wage|rate|email|phone|cell|${ROLES.join("|")})\\b.*$`, "i");
  const name = m[1].replace(stop, "").replace(/[.,;:!]+$/, "").trim();
  if (!name || /^(called|named|a|an|the|new|employee|crew)$/i.test(name)) return null;
  return name === name.toLowerCase() ? cap(name) : name;
}

/**
 * Every dollar amount with what it is: the nearest "charge"/"pay" word before it (since the previous amount),
 * else the words right after it ("$32 wage"). "charge 50 pay 25" and "bill him 55 and pay him 24" both work.
 */
function amounts(text: string): { n: number; kind: "charge" | "wage" | null }[] {
  const out: { n: number; kind: "charge" | "wage" | null }[] = [];
  const re = /\$?\s*(\d+(?:\.\d{1,2})?)(?![\d.])/g;
  let prevEnd = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(prevEnd, m.index);
    const after = text.slice(m.index + m[0].length).split(/[,;.]|\band\b/i)[0].split(/\s+/).slice(0, 4).join(" ");
    const lastWord = (s: string) => {
      const words = [...s.matchAll(new RegExp(`${CHARGE_WORDS.source}|${WAGE_WORDS.source}`, "gi"))];
      const w = words[words.length - 1]?.[0];
      return !w ? null : WAGE_WORDS.test(w) && !CHARGE_WORDS.test(w) ? "wage" : "charge";
    };
    out.push({ n: Number(m[1]), kind: lastWord(before) ?? lastWord(after) });
    prevEnd = m.index + m[0].length;
  }
  return out;
}

export function readEmployeeText(raw: string, awaiting?: string): EmployeeDraft {
  const out: EmployeeDraft = {};
  const name = employeeName(raw);
  if (name) out.name = name;
  else if (awaiting === "employeeName") {
    const plain = raw.replace(EMAIL_RE, " ").replace(PHONE_RE, " ").replace(/[.,!]+$/, "").trim();
    if (plain && plain.split(/\s+/).length <= 4 && !/\d/.test(plain)) out.name = plain === plain.toLowerCase() ? cap(plain) : plain;
  }

  const role = raw.match(ROLE_RE);
  const titled = raw.match(/\b(?:title|job title|position|role)\s*(?:is|:)?\s+([A-Za-z][A-Za-z ]{1,30}?)(?:[,.;]|$)/i);
  if (titled) out.title = cap(titled[1].trim().toLowerCase());
  else if (role) out.title = cap(role[1].toLowerCase().replace("laborer", "labourer"));

  const email = raw.match(EMAIL_RE);
  if (email) out.email = email[0].toLowerCase();
  const phone = raw.match(PHONE_RE);
  if (phone) out.phone = phone[0].trim();

  if (/\b(included|include|covered|built)\b.*\bmachine\b|\bin (the )?machine rate\b|\bnot billed\b|\bdon'?t bill\b|\bno charge\b/i.test(raw)) {
    out.included = true;
    if (out.chargeRate === undefined && /\bnot billed\b|\bdon'?t bill\b|\bno charge\b/i.test(raw)) out.chargeRate = 0;
  } else if (/\bbilled separately\b|\bnot included\b/i.test(raw)) out.included = false;

  // Dollar amounts: charge rate and wage, read by the words in the same piece of the sentence.
  const loose: number[] = [];
  for (const { n, kind } of amounts(raw.replace(EMAIL_RE, " ").replace(PHONE_RE, " "))) {
    if (!(n >= 0) || n > 10000) continue;
    if (kind === "wage") out.wage = n;
    else if (kind === "charge") out.chargeRate = n;
    else loose.push(n);
  }
  // A bare answer to "what do you charge?" / "what do you pay?".
  if (awaiting === "chargeRate" && out.chargeRate === undefined && loose.length) out.chargeRate = loose.shift();
  if (awaiting === "wage" && out.wage === undefined && loose.length) out.wage = loose.shift();
  if (awaiting === "chargeRate" && out.chargeRate === undefined && /^(none|nothing|no|zero|0|n\/a)\b/i.test(raw.trim())) out.chargeRate = 0;
  // "Mike Doyle, operator, $65 and $32": the first is what you charge, the second what you pay.
  if (out.chargeRate === undefined && out.wage === undefined && loose.length >= 2) {
    const [a, b] = loose;
    out.chargeRate = Math.max(a, b);
    out.wage = Math.min(a, b);
  } else if (loose.length === 1 && awaiting === undefined) {
    if (out.chargeRate !== undefined && out.wage === undefined) out.wage = loose[0];
    else if (out.wage !== undefined && out.chargeRate === undefined) out.chargeRate = loose[0];
  }
  return out;
}

/** Newer answers win; blanks never wipe what was already said. */
export function mergeEmployee(prev: EmployeeDraft | undefined, next: EmployeeDraft): EmployeeDraft {
  const out: EmployeeDraft = { ...(prev || {}) };
  for (const [k, v] of Object.entries(next)) if (v !== undefined && v !== null && v !== "") (out as any)[k] = v;
  return out;
}

/** What to ask next, or null when there's enough to show the preview. */
export function employeeQuestion(d: EmployeeDraft | undefined): { field: "employeeName" | "chargeRate" | "wage"; text: string } | null {
  if (!d?.name) return { field: "employeeName", text: "What's their name? You can give me everything at once, like: \"Mike Doyle, operator, charge $65/hr, pay $32/hr\"." };
  // Someone covered by the machine rate isn't billed, so there's no charge rate to ask for.
  if (d.chargeRate === undefined && !d.included) {
    return { field: "chargeRate", text: `What do you charge customers per hour for ${d.name}? Say "none" if they're covered by the machine rate.` };
  }
  if (d.wage === undefined) return { field: "wage", text: `And what do you pay ${d.name} per hour?` };
  return null;
}
