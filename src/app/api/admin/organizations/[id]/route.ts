import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/owner-guard";
import { trialStartUpdate } from "@/lib/trial";
import { accessUntilUpdate, addDays, billedByStripe } from "@/lib/admin-plan";

const DAY = 24 * 60 * 60 * 1000;
const fmt = (d: Date | null) => (d ? d.toLocaleDateString("en-CA", { timeZone: "America/Toronto" }) : "none");

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const { action, reason } = body as { action?: string; reason?: string };
  const { id } = await params;

  const existing = await prisma.organization.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Company not found." }, { status: 404 });

  const updates: Record<string, any> = {};
  let logAction = "";
  let logReason: string | null = reason || null;

  if (action === "approve") {
    updates.status = "Approved";
    updates.approvedAt = new Date();
    updates.approvedById = owner.userId;
    const trial = trialStartUpdate(existing);
    if (trial) Object.assign(updates, trial);
    logAction = "Approved";
  } else if (action === "deny") {
    updates.status = "Denied";
    updates.deniedAt = new Date();
    updates.deniedReason = reason || null;
    logAction = "Denied";
  } else if (action === "suspend") {
    updates.status = "Suspended";
    updates.suspendedAt = new Date();
    logAction = "Suspended";
  } else if (action === "restore") {
    updates.status = "Approved";
    updates.suspendedAt = null;
    logAction = "Restored";
  } else if (action === "add_days" || action === "set_end" || action === "end_now") {
    if (billedByStripe(existing)) {
      return NextResponse.json(
        { error: "This company pays through Stripe. Change its billing dates in your Stripe dashboard so the two stay in step." },
        { status: 409 }
      );
    }
    const now = new Date();
    const oldEnd = existing.subscriptionStatus === "trialing" ? existing.trialEnd : null;
    let end: Date;
    if (action === "add_days") {
      const days = Math.round(Number(body.days));
      if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 730) {
        return NextResponse.json({ error: "Enter a number of days between -730 and 730." }, { status: 400 });
      }
      end = days > 0 ? addDays(oldEnd, days, now) : new Date((oldEnd || now).getTime() + days * DAY);
      if (end < now) end = now;
    } else if (action === "set_end") {
      const raw = String(body.date || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return NextResponse.json({ error: "Pick a valid end date." }, { status: 400 });
      // End of that day, Eastern time, so "until Jan 10" includes all of Jan 10 across Canada.
      end = new Date(`${raw}T23:59:59-05:00`);
      if (isNaN(end.getTime())) return NextResponse.json({ error: "Pick a valid end date." }, { status: 400 });
      if (end.getTime() - now.getTime() > 3 * 365 * DAY) return NextResponse.json({ error: "Pick a date within 3 years." }, { status: 400 });
    } else {
      end = now;
    }
    Object.assign(updates, accessUntilUpdate(existing, end, now));
    logAction = action === "end_now" ? "Access ended" : "Access changed";
    logReason = `${fmt(oldEnd)} → ${fmt(end)}${reason ? ` (${reason})` : ""}`;
  } else {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  const org = await prisma.organization.update({ where: { id }, data: updates });
  await prisma.auditLog.create({
    data: { organizationId: id, adminUserId: owner.userId, action: logAction, reason: logReason },
  });

  return NextResponse.json({ ok: true, id: org.id });
}
