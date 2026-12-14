import { NextResponse } from "next/server";
import { accessBlock, accessMessage, canAccessApp } from "@/lib/access";

export function blockedOrganizationResponse(session: { user?: any } | null) {
  const user = session?.user as any;
  if (!user) return null;
  // Crew logins only use the /api/crew routes; every company API that calls this guard turns them away.
  if (user.role === "crew") {
    return NextResponse.json({ error: "Your crew login can only see your own jobs.", code: "crew" }, { status: 403 });
  }
  if (canAccessApp(user.organizationStatus, !!user.isOwner)) return null;
  return NextResponse.json(
    { error: accessMessage(user.organizationStatus), code: accessBlock(user.organizationStatus) },
    { status: 403 }
  );
}
