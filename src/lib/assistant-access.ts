import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { assistantEntitlementUpdate, billingAccess } from "@/lib/billing";
import { isConfiguredOwner } from "@/lib/owner";

/** Who may use the assistant: an approved company with an active trial or subscription (or the platform owner testing). */
export async function assistantAccess(session: Session | null): Promise<{ response: NextResponse } | { orgId: string; userId: string }> {
  const orgId = (session?.user as any)?.organizationId as string | undefined;
  const userId = (session?.user as any)?.id as string | undefined;
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return { response: blocked };
  if (!orgId || !userId) return { response: NextResponse.json({ error: "Please sign in again." }, { status: 401 }) };

  const org = await prisma.organization.findUnique({ where: { id: orgId } });
  if (!org) return { response: NextResponse.json({ error: "Your company account was not found." }, { status: 404 }) };
  const entitlement = assistantEntitlementUpdate(org);
  const current = Object.keys(entitlement.updates).length
    ? await prisma.organization.update({ where: { id: org.id }, data: entitlement.updates })
    : org;
  const access = entitlement.access.allowed ? entitlement.access : billingAccess(current);
  // The platform owner can always use the assistant on their own account.
  const ownerTesting = isConfiguredOwner(userId, (session?.user as any)?.email) && current.status === "Approved";
  if (!access.allowed && !ownerTesting) return { response: NextResponse.json({ error: access.message, billing: true }, { status: 402 }) };
  return { orgId, userId };
}
