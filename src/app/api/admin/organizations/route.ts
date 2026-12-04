import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/owner-guard";
import { planSummary } from "@/lib/admin-plan";

export async function GET() {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const orgs = await prisma.organization.findMany({
    select: {
      id: true,
      name: true,
      status: true,
      createdAt: true,
      subscriptionStatus: true,
      stripeSubscriptionId: true,
      trialStart: true,
      trialEnd: true,
      currentPeriodEnd: true,
      cancelAtPeriodEnd: true,
      graceUntil: true,
      users: { take: 1, orderBy: { createdAt: "asc" }, select: { name: true, email: true } },
      _count: { select: { equipment: true, users: true } },
      auditLogs: { take: 5, orderBy: { createdAt: "desc" }, select: { action: true, reason: true, createdAt: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const organizations = orgs.map(({ stripeSubscriptionId, ...o }) => ({
    ...o,
    plan: planSummary({ ...o, stripeSubscriptionId }),
  }));

  const counts = {
    pending: orgs.filter((o) => o.status === "Pending").length,
    approved: orgs.filter((o) => o.status === "Approved").length,
    denied: orgs.filter((o) => o.status === "Denied").length,
    suspended: orgs.filter((o) => o.status === "Suspended").length,
    trialing: organizations.filter((o) => o.subscriptionStatus === "trialing" && o.plan.hasAccess).length,
    paying: organizations.filter((o) => o.subscriptionStatus === "active").length,
    total: orgs.length,
  };

  return NextResponse.json({ organizations, counts });
}
