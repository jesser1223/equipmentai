import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { blockedOrganizationResponse } from "@/lib/access-guard";
import { prisma } from "@/lib/prisma";
import { deletePhoto, photoStorageConfigured, uploadPhoto } from "@/lib/photo-storage";

async function orgOf() {
  const session = await auth();
  const blocked = blockedOrganizationResponse(session);
  if (blocked) return { error: blocked };
  const orgId = (session?.user as any)?.organizationId as string | undefined;
  if (!orgId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  return { orgId };
}

function imageType(b: Uint8Array) {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg" as const;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png" as const;
  return null;
}

/** Upload the company logo (PNG or JPG). It's shown on invoices, quotes and emails. */
export async function PUT(req: Request) {
  const r = await orgOf();
  if (r.error) return r.error;
  if (!photoStorageConfigured()) return NextResponse.json({ error: "Logo uploads aren't available right now." }, { status: 503 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image." }, { status: 400 });
  if (file.size > 2 * 1024 * 1024) return NextResponse.json({ error: "The logo must be 2 MB or smaller." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = imageType(bytes);
  if (!type) return NextResponse.json({ error: "Use a PNG or JPG image." }, { status: 400 });
  await deletePhoto(`${r.orgId}/logo.${type === "png" ? "jpg" : "png"}`);
  await uploadPhoto(`${r.orgId}/logo.${type}`, bytes, type === "png" ? "image/png" : "image/jpeg");
  const origin = process.env.AUTH_URL?.replace(/\/$/, "") || new URL(req.url).origin;
  const logoUrl = `${origin}/api/logo/${r.orgId}?v=${Date.now()}`;
  await prisma.organization.update({ where: { id: r.orgId }, data: { logoUrl } });
  return NextResponse.json({ logoUrl });
}

export async function DELETE() {
  const r = await orgOf();
  if (r.error) return r.error;
  await deletePhoto(`${r.orgId}/logo.png`);
  await deletePhoto(`${r.orgId}/logo.jpg`);
  await prisma.organization.update({ where: { id: r.orgId }, data: { logoUrl: null } });
  return NextResponse.json({ logoUrl: null });
}
