/** Reads and checks the employee form. */
export function readEmployee(body: any): { ok: true; data: { name: string; title: string | null; phone: string | null; email: string | null; chargeRate: number; wage: number; includedByDefault: boolean; notes: string | null; active?: boolean } } | { ok: false; error: string } {
  const name = String(body?.name ?? "").trim();
  if (!name) return { ok: false, error: "Name is required." };
  const money = (v: unknown, label: string) => {
    if (v === null || v === undefined || v === "") return 0;
    const n = Number(v);
    return isNaN(n) || n < 0 ? label : Math.round(n * 100) / 100;
  };
  const chargeRate = money(body?.chargeRate, "Charge rate must be a number of 0 or more.");
  if (typeof chargeRate === "string") return { ok: false, error: chargeRate };
  const wage = money(body?.wage, "Wage must be a number of 0 or more.");
  if (typeof wage === "string") return { ok: false, error: wage };
  const email = String(body?.email ?? "").trim().toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That email address doesn't look right." };
  const text = (v: unknown) => String(v ?? "").trim() || null;
  return {
    ok: true,
    data: {
      name, title: text(body?.title), phone: text(body?.phone), email, chargeRate, wage,
      includedByDefault: !!body?.includedByDefault, notes: text(body?.notes),
      ...(body?.active === undefined ? {} : { active: !!body.active }),
    },
  };
}

/** Invite links last a week (password reset links last 30 minutes). */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
