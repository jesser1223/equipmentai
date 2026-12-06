/**
 * JARVIS connection (owner request 2026-12-05): lets the owner's JARVIS / Workforce see sign-ups, trials and
 * subscriptions, and record the OWNER's approve/deny decision on a pending sign-up.
 *
 * - Off unless JARVIS_API_TOKEN (32+ random characters) is set; every request needs `Authorization: Bearer <token>`.
 * - Read: counts and per-company usage. Write: approve or deny a company that is still Pending, nothing else
 *   (no suspend/restore, no billing, no user data changes). Each decision carries the owner's words and is written
 *   to the same admin audit log as the admin page, attributed to the configured owner.
 * - JARVIS only relays a decision the owner confirmed by voice or chat; it never decides on its own.
 */
import { NextResponse } from "next/server";
import { timingSafeEqual, createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { trialStartUpdate } from "@/lib/trial";

export const dynamic = "force-dynamic";

function authorized(req: Request) {
  const token = process.env.JARVIS_API_TOKEN?.trim();
  if (!token || token.length < 32) return false;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = createHash("sha256").update(given).digest(), b = createHash("sha256").update(token).digest();
  return given.length > 0 && timingSafeEqual(a, b);
}
const deny = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });

export async function GET(req: Request) {
  if (!authorized(req)) return deny();
  const now = Date.now(), day = 86_400_000;
  const orgs = await prisma.organization.findMany({
    orderBy: { createdAt: "desc" }, take: 500,
    select: { id: true, name: true, status: true, email: true, phone: true, address: true, createdAt: true, approvedAt: true,
      subscriptionStatus: true, trialStart: true, trialEnd: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, canceledAt: true, paymentFailedAt: true,
      users: { select: { email: true, createdAt: true }, take: 5 },
      _count: { select: { equipment: true, customers: true, quotes: true, jobs: true, invoices: true } } },
  });
  const count = (f: (o: typeof orgs[number]) => boolean) => orgs.filter(f).length;
  const paying = count(o => o.subscriptionStatus === "active");
  return NextResponse.json({
    at: new Date(now).toISOString(),
    totals: {
      companies: orgs.length, pending: count(o => o.status === "Pending"), approved: count(o => o.status === "Approved"), denied: count(o => o.status === "Denied"), suspended: count(o => o.status === "Suspended"),
      signupsLast7Days: count(o => now - o.createdAt.getTime() < 7 * day), signupsLast30Days: count(o => now - o.createdAt.getTime() < 30 * day),
      trialing: count(o => o.subscriptionStatus === "trialing" || (!o.subscriptionStatus && !!o.trialEnd && o.trialEnd.getTime() > now)),
      paying, pastDue: count(o => o.subscriptionStatus === "past_due" || o.subscriptionStatus === "unpaid"), canceled: count(o => o.subscriptionStatus === "canceled"),
    },
    companies: orgs.map(o => ({
      id: o.id, name: o.name, status: o.status, email: o.email, phone: o.phone, address: o.address, signedUpAt: o.createdAt.toISOString(), approvedAt: o.approvedAt?.toISOString() ?? null,
      userEmails: o.users.map(u => u.email), subscription: o.subscriptionStatus, trialEnd: o.trialEnd?.toISOString() ?? null, cancelAtPeriodEnd: o.cancelAtPeriodEnd, paymentFailed: !!o.paymentFailedAt,
      usage: o._count,
    })),
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  if (!authorized(req)) return deny();
  const owner = process.env.OWNER_USER_ID?.trim();
  if (!owner) return NextResponse.json({ error: "Owner is not configured" }, { status: 503 });
  let body: { action?: unknown; id?: unknown; ownerWords?: unknown; reason?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const { action, id, ownerWords, reason } = body;
  if ((action !== "approve" && action !== "deny") || typeof id !== "string" || !/^[a-z0-9]{10,40}$/i.test(id) || typeof ownerWords !== "string" || ownerWords.trim().length < 2)
    return NextResponse.json({ error: "Expected { action: approve|deny, id, ownerWords }" }, { status: 400 });
  const existing = await prisma.organization.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Organization not found" }, { status: 404 });
  if (existing.status !== "Pending") return NextResponse.json({ error: `Only pending sign-ups can be decided here (this one is ${existing.status})` }, { status: 409 });
  const updates: Record<string, unknown> = action === "approve"
    ? { status: "Approved", approvedAt: new Date(), approvedById: owner, ...(trialStartUpdate(existing) ?? {}) }
    : { status: "Denied", deniedAt: new Date(), deniedReason: typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 300) : "Denied by the owner" };
  const r = await prisma.organization.updateMany({ where: { id, status: "Pending" }, data: updates });
  if (r.count !== 1) return NextResponse.json({ error: "Already decided" }, { status: 409 });
  await prisma.auditLog.create({ data: { organizationId: id, adminUserId: owner, action: action === "approve" ? "Approved" : "Denied", reason: `Owner via JARVIS: "${ownerWords.trim().slice(0, 200)}"${typeof reason === "string" && reason.trim() ? ` (${reason.trim().slice(0, 150)})` : ""}` } });
  return NextResponse.json({ id, status: updates.status, name: existing.name });
}
