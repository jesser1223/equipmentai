import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { accessMessage, canAccessApp } from "@/lib/access";

/** For /api/crew routes: the signed-in crew member and their employee record, or a response to send back. */
export async function crewMember() {
  const session = await auth();
  const user = session?.user as any;
  if (!user?.id) return { error: NextResponse.json({ error: "Please sign in." }, { status: 401 }) };
  if (user.role !== "crew") return { error: NextResponse.json({ error: "This is for crew logins." }, { status: 403 }) };
  if (!canAccessApp(user.organizationStatus, false)) return { error: NextResponse.json({ error: accessMessage(user.organizationStatus) }, { status: 403 }) };
  const employee = await prisma.employee.findFirst({
    where: { userId: user.id, organizationId: user.organizationId, active: true },
    include: { organization: { select: { name: true, phone: true } } },
  });
  if (!employee) return { error: NextResponse.json({ error: "Your crew login isn't linked to an employee any more. Ask your employer." }, { status: 403 }) };
  return { employee };
}
