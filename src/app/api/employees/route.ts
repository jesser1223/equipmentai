import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { readEmployee } from "@/lib/employees";

export async function GET() {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  const orgId = (session?.user as any)?.organizationId;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const employees = await prisma.employee.findMany({
    where: { organizationId: orgId },
    include: { user: { select: { id: true, email: true, createdAt: true, resetTokens: { where: { usedAt: null }, select: { expiresAt: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 } } }, _count: { select: { jobs: true } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  // Login state for the list: none, invited (link not used yet) or active.
  const now = new Date();
  return NextResponse.json(employees.map(({ user, ...e }) => {
    // Invite links last a week; a 30-minute forgot-password link isn't an invite.
    const t = user?.resetTokens[0];
    const pending = t && t.expiresAt.getTime() - t.createdAt.getTime() > 60 * 60 * 1000 ? t : null;
    const login = !user ? "none" : pending ? (pending.expiresAt > now ? "invited" : "expired") : "active";
    return { ...e, login, loginEmail: user?.email ?? null };
  }));
}

export async function POST(req: Request) {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  const orgId = (session?.user as any)?.organizationId;
  if (!orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = readEmployee(await req.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const employee = await prisma.employee.create({ data: { ...parsed.data, organizationId: orgId } });
  return NextResponse.json(employee, { status: 201 });
}
