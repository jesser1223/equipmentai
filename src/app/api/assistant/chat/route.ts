import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { assistantAccess } from "@/lib/assistant-access";
import { AgentContext, handleMessage } from "@/lib/assistant-agent";
import { safeTimeZone } from "@/lib/assistant-nlu";

const FRIENDLY_ERROR = "Sorry, something went wrong on my side and nothing was saved. Please try again in a moment.";

export async function POST(req: Request) {
  const session = await auth();
  const gate = await assistantAccess(session);
  if ("response" in gate) return gate.response;
  const { orgId, userId } = gate;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "That request couldn't be read. Please try again." }, { status: 400 });
  }
  const message = String(body?.message || "").trim().slice(0, 1000);
  const choice = body?.choice && typeof body.choice.field === "string" && typeof body.choice.id === "string" ? body.choice : undefined;
  if (!message && !choice) return NextResponse.json({ error: "Type a message first." }, { status: 400 });
  const tz = safeTimeZone(body?.timeZone);

  try {
    const conversation = body.conversationId
      ? await prisma.aiConversation.findFirst({ where: { id: String(body.conversationId), organizationId: orgId, userId } })
      : await prisma.aiConversation.create({ data: { organizationId: orgId, userId, title: (message || "New chat").slice(0, 80), context: {} } });
    if (!conversation) return NextResponse.json({ error: "That conversation was not found. Start a new chat." }, { status: 404 });

    await prisma.aiMessage.create({ data: { conversationId: conversation.id, role: "user", content: message || "(choice)" } });

    const context = (conversation.context || {}) as AgentContext;
    const { result, context: next } = await handleMessage(
      { orgId, userId, conversationId: conversation.id, tz },
      context,
      message,
      choice,
    );

    await prisma.aiConversation.update({ where: { id: conversation.id }, data: { context: JSON.parse(JSON.stringify(next)) } });
    await prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        role: "assistant",
        content: result.reply,
        toolCalls: JSON.parse(JSON.stringify({ card: result.card, options: result.options, links: result.links })),
      },
    });
    await prisma.aiUsage.create({ data: { organizationId: orgId, userId, model: "built-in", status: "success", toolCount: result.card ? 1 : 0 } }).catch(() => {});

    return NextResponse.json({ conversationId: conversation.id, ...result, pendingActionId: next.pendingActionId || null });
  } catch (err) {
    console.error("[assistant] chat failed", err);
    await prisma.aiUsage.create({ data: { organizationId: orgId, userId, model: "built-in", status: "failed", toolCount: 0 } }).catch(() => {});
    return NextResponse.json({ error: FRIENDLY_ERROR }, { status: 500 });
  }
}
