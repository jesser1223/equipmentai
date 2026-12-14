import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { readEmployee } from "@/lib/employees";
import { closeLogin } from "@/lib/crew-login";

async function owned(req: Promise<{ id: string }>) {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return { error: blocked };
  const orgId = (session?.user as any)?.organizationId as string | undefined;
  if (!orgId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const { id } = await req;
  const employee = await prisma.employee.findFirst({ where: { id, organizationId: orgId }, include: { _count: { select: { jobs: true } } } });
  if (!employee) return { error: NextResponse.json({ error: "Employee not found." }, { status: 404 }) };
  return { employee, orgId };
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await owned(params);
  if ("error" in r) return r.error;
  const parsed = readEmployee(await req.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const employee = await prisma.employee.update({ where: { id: r.employee.id }, data: parsed.data });
  // Someone marked inactive can't keep using their crew login.
  if (parsed.data.active === false && r.employee.userId) await closeLogin(r.employee.userId);
  return NextResponse.json(employee);
}

/** Deletes someone with no jobs; anyone who has worked a job is kept for the records and marked inactive instead. */
export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await owned(params);
  if ("error" in r) return r.error;
  if (r.employee.userId) await closeLogin(r.employee.userId);
  if (r.employee._count.jobs > 0) {
    await prisma.employee.update({ where: { id: r.employee.id }, data: { active: false } });
    return NextResponse.json({ ok: true, deactivated: true, message: `${r.employee.name} has worked jobs, so they were marked inactive instead of deleted.` });
  }
  await prisma.employee.delete({ where: { id: r.employee.id } });
  return NextResponse.json({ ok: true });
}
