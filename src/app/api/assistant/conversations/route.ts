import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { blockedOrganizationResponse } from "@/lib/access-guard";

export async function GET() {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return blocked;
  const orgId = (session?.user as any)?.organizationId;
  const userId = (session?.user as any)?.id;
  if (!orgId || !userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Each person sees their own chats.
  const conversations = await prisma.aiConversation.findMany({
    where: { organizationId: orgId, userId },
    orderBy: { updatedAt: "desc" },
    take: 20,
    include: { messages: { orderBy: { createdAt: "asc" }, take: 80 } },
  });
  return NextResponse.json(
    conversations.map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      pendingActionId: (c.context as any)?.pendingActionId || null,
      messages: c.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, ...((m.toolCalls as any) || {}) })),
    })),
  );
}
