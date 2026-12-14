import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { Resend } from "resend";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { generateResetToken, hashResetToken } from "@/lib/password-reset";
import { INVITE_TTL_MS } from "@/lib/employees";
import { closeLogin } from "@/lib/crew-login";

async function load(params: Promise<{ id: string }>) {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return { error: blocked };
  const orgId = (session?.user as any)?.organizationId as string | undefined;
  if (!orgId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const { id } = await params;
  const employee = await prisma.employee.findFirst({ where: { id, organizationId: orgId }, include: { organization: { select: { name: true } } } });
  if (!employee) return { error: NextResponse.json({ error: "Employee not found." }, { status: 404 }) };
  return { employee, orgId };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Invite (or re-invite) an employee to the crew app. Creates their crew login if needed and a link, valid for a week,
 * to set their password. The link is returned so it can be copied and texted; with { send: true } it's also emailed.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await load(params);
  if ("error" in r) return r.error;
  const { employee, orgId } = r;
  const body = await req.json().catch(() => ({}));
  if (!employee.active) return NextResponse.json({ error: `${employee.name} is marked inactive. Make them active first.` }, { status: 400 });
  const email = employee.email?.trim().toLowerCase();
  if (!email) return NextResponse.json({ error: `Add an email address for ${employee.name} first. It's their username.` }, { status: 400 });

  const existing = await prisma.user.findUnique({ where: { email }, include: { employee: { select: { id: true } } } });
  if (existing && (existing.role !== "crew" || existing.organizationId !== orgId || (existing.employee && existing.employee.id !== employee.id))) {
    return NextResponse.json({ error: "That email already has an EquipmentAI login. Use a different email for their crew login." }, { status: 409 });
  }

  let userId = existing?.id ?? null;
  if (!userId && employee.userId) {
    // Their email changed since the last invite: move the login to the new email.
    const prev = await prisma.user.update({ where: { id: employee.userId }, data: { email, name: employee.name } }).catch(() => null);
    userId = prev?.id ?? null;
  }
  if (!userId) {
    const user = await prisma.user.create({
      data: { name: employee.name, email, role: "crew", organizationId: orgId, passwordHash: await bcrypt.hash(randomBytes(24).toString("hex"), 10) },
    });
    userId = user.id;
  }

  const token = generateResetToken();
  await prisma.$transaction([
    prisma.employee.update({ where: { id: employee.id }, data: { userId } }),
    prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.passwordResetToken.create({ data: { userId, tokenHash: hashResetToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS) } }),
  ]);

  const base = (process.env.AUTH_URL || process.env.NEXTAUTH_URL || new URL(req.url).origin).replace(/\/$/, "");
  const link = `${base}/reset-password?token=${token}&invite=1`;

  let emailed = false;
  let emailError: string | null = null;
  if (body.send) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM?.trim();
    if (!apiKey || !from || from.endsWith("@resend.dev")) {
      emailError = "Email isn't set up, so copy the link and send it yourself.";
    } else {
      const company = esc(employee.organization.name);
      const result = await new Resend(apiKey).emails.send({
        from: `${employee.organization.name} via EquipmentAI <${from}>`,
        to: email,
        subject: `${employee.organization.name} added you to their crew app`,
        html: `<p>Hi ${esc(employee.name)},</p><p>${company} uses EquipmentAI to schedule jobs. Set a password to see your jobs and log your hours from your phone:</p><p><a href="${link}">Set up your login</a></p><p>Your username is ${esc(email)}. This link works for 7 days.</p>`,
      });
      if (result.error) emailError = "The email couldn't be sent. Copy the link and send it yourself.";
      else emailed = true;
    }
  }
  return NextResponse.json({ ok: true, link, emailed, emailError, email });
}

/** Remove someone's crew login. Their employee record and job history stay. */
export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await load(params);
  if ("error" in r) return r.error;
  if (r.employee.userId) {
    await closeLogin(r.employee.userId);
    await prisma.employee.update({ where: { id: r.employee.id }, data: { userId: null } });
  }
  return NextResponse.json({ ok: true });
}
