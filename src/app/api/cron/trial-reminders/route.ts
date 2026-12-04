import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Resend } from "resend";
import { daysRemaining } from "@/lib/trial";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM) {
    return NextResponse.json({ skipped: "Email is not configured." });
  }
  const orgs = await prisma.organization.findMany({
    where: { subscriptionStatus: "trialing", status: "Approved", trialStart: { not: null }, trialEnd: { not: null } },
    include: { users: { take: 1, orderBy: { createdAt: "asc" } } },
  });
  const resend = new Resend(process.env.RESEND_API_KEY);
  let sent = 0;
  for (const org of orgs) {
    // Timed from the trial end date, so trials the owner lengthens or shortens still get the right emails.
    const left = daysRemaining(org.trialEnd);
    const user = org.users[0];
    if (!user?.email || left == null || org.trialEnd! < new Date(Date.now() - 24 * 60 * 60 * 1000)) continue;
    const mark = left === 10 ? "trialReminder20At" : left === 3 ? "trialReminder27At" : left <= 1 ? "trialReminder30At" : null;
    if (!mark || (org as any)[mark]) continue;
    const claimed = await prisma.organization.updateMany({
      where: { id: org.id, [mark]: null },
      data: { [mark]: new Date() },
    });
    if (claimed.count !== 1) continue;
    const ending = mark === "trialReminder30At";
    const subject = ending ? "Your EquipmentAI trial ends today" : `Your EquipmentAI trial: ${left} days left`;
    const body = ending
      ? "Your free trial ends today. Add a payment method on the Billing page to keep access. Your data stays in place."
      : `Your EquipmentAI free trial has ${left} days left. No action is needed until the trial ends.`;
    try {
      await resend.emails.send({
        from: process.env.RESEND_FROM,
        to: user.email,
        subject,
        text: body,
      });
      sent += 1;
    } catch {
      await prisma.organization.update({ where: { id: org.id }, data: { [mark]: null } });
    }
  }
  return NextResponse.json({ sent });
}
