/** Reads a one-line Canadian address ("48 Essa Rd, Barrie, ON L4N 3K4") into its parts. */

export type AddressParts = { street: string; city: string; province: string; postalCode: string; country: string };

const PROVINCES = ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"];
const PROVINCE_NAMES: Record<string, string> = {
  alberta: "AB", "british columbia": "BC", manitoba: "MB", "new brunswick": "NB", "newfoundland and labrador": "NL", newfoundland: "NL",
  "nova scotia": "NS", "northwest territories": "NT", nunavut: "NU", ontario: "ON", "prince edward island": "PE", quebec: "QC", "québec": "QC",
  saskatchewan: "SK", yukon: "YT",
};
const POSTAL_RE = /\b([A-Za-z]\d[A-Za-z])\s?(\d[A-Za-z]\d)\b/;

function provinceOf(part: string): string | null {
  const word = part.replace(POSTAL_RE, "").trim();
  const code = word.toUpperCase();
  if (PROVINCES.includes(code)) return code;
  return PROVINCE_NAMES[word.toLowerCase()] || null;
}

export function parseAddress(value?: string | null): AddressParts {
  const parts = (value || "").split(",").map((p) => p.trim()).filter(Boolean);
  const out: AddressParts = { street: "", city: "", province: "", postalCode: "", country: "" };
  if (!parts.length) return out;

  if (/^(canada|ca)$/i.test(parts[parts.length - 1])) out.country = "Canada", parts.pop();
  // Postal code: its own part, or glued to the province ("ON L4N 3K4").
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = parts[i].match(POSTAL_RE);
    if (m) {
      out.postalCode = `${m[1]} ${m[2]}`.toUpperCase();
      parts[i] = parts[i].replace(POSTAL_RE, "").trim();
      if (!parts[i]) parts.splice(i, 1);
      break;
    }
  }
  const pi = parts.findIndex((p, i) => i > 0 && provinceOf(p));
  if (pi > 0) {
    out.province = provinceOf(parts[pi])!;
    parts.splice(pi, 1);
  }
  out.street = parts[0] || "";
  out.city = parts.slice(1).join(", ");
  // "Barrie, ON" with no street: a city and province only.
  if (parts.length === 1 && out.province && !/\d/.test(parts[0])) { out.city = parts[0]; out.street = ""; }
  if (!out.country && (out.province || out.postalCode)) out.country = "Canada";
  return out;
}

/** The company's own city and province, used as sensible defaults for new jobs. */
export function homeArea(companyAddress?: string | null) {
  const a = parseAddress(companyAddress);
  return { city: a.city, province: a.province, country: a.country || "Canada" };
}
