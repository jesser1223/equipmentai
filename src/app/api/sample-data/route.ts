import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { requestTimeZone } from "@/lib/dates";
import { createSampleData, hasSampleData, removeSampleData } from "@/lib/sample-data";

async function orgOf() {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return { error: blocked };
  const orgId = (session?.user as any)?.organizationId as string | undefined;
  if (!orgId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  return { orgId };
}

export async function GET() {
  const r = await orgOf();
  if (r.error) return r.error;
  return NextResponse.json({ hasSample: await hasSampleData(prisma, r.orgId) });
}

/** Fills the company with clearly-marked sample customers, machines, jobs and invoices to try the app with. */
export async function POST(req: Request) {
  const r = await orgOf();
  if (r.error) return r.error;
  const result = await createSampleData(prisma, r.orgId, requestTimeZone(req));
  return NextResponse.json(result);
}

/** Removes only the sample records. */
export async function DELETE() {
  const r = await orgOf();
  if (r.error) return r.error;
  return NextResponse.json(await removeSampleData(prisma, r.orgId));
}
