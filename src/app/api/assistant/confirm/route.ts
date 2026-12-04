import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { assistantAccess } from "@/lib/assistant-access";
import { AgentContext, confirmAction } from "@/lib/assistant-agent";
import { safeTimeZone } from "@/lib/assistant-nlu";

/** Confirm or cancel the preview card the assistant is waiting on. */
export async function POST(req: Request) {
  const session = await auth();
  const gate = await assistantAccess(session);
  if ("response" in gate) return gate.response;
  const { orgId, userId } = gate;

  const body = await req.json().catch(() => ({}));
  const actionId = String(body?.actionId || "");
  const conversationId = String(body?.conversationId || "");
  const decision = body?.decision === "cancel" ? "cancel" : "confirm";
  if (!actionId || !conversationId) return NextResponse.json({ error: "Missing request details. Please ask again." }, { status: 400 });

  try {
    const conversation = await prisma.aiConversation.findFirst({ where: { id: conversationId, organizationId: orgId, userId } });
    if (!conversation) return NextResponse.json({ error: "That conversation was not found." }, { status: 404 });
    const context = (conversation.context || {}) as AgentContext;

    let result: { reply: string; links?: { label: string; href: string }[]; card?: unknown; options?: unknown; ok?: boolean };
    let next: AgentContext;
    if (context.pendingActionId !== actionId) {
      result = { reply: "That preview is no longer active (it was replaced, cancelled or already saved). Nothing new was saved." };
      next = context;
    } else if (decision === "cancel") {
      await prisma.aiAction.updateMany({ where: { id: actionId, organizationId: orgId, status: "pending" }, data: { status: "cancelled" } });
      result = { reply: "Cancelled. Nothing was saved." };
      next = {};
    } else {
      const out = await confirmAction({ orgId, userId, conversationId, tz: safeTimeZone(body?.timeZone) }, context, actionId);
      result = out.result;
      next = out.context;
    }

    await prisma.aiMessage.create({ data: { conversationId, role: "user", content: decision === "cancel" ? "Cancel" : "Confirm" } });
    await prisma.aiMessage.create({
      data: { conversationId, role: "assistant", content: result.reply, toolCalls: JSON.parse(JSON.stringify({ links: result.links, card: result.card, options: result.options })) },
    });
    await prisma.aiConversation.update({ where: { id: conversationId }, data: { context: JSON.parse(JSON.stringify(next)) } });
    return NextResponse.json({ conversationId, ...result, pendingActionId: next.pendingActionId || null });
  } catch (err) {
    console.error("[assistant] confirm failed", err);
    return NextResponse.json({ error: "Sorry, something went wrong and nothing was saved. Please try again." }, { status: 500 });
  }
}
