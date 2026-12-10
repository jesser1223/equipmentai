import { NextResponse } from "next/server";
import { downloadPhoto, photoStorageConfigured } from "@/lib/photo-storage";

/** A company's uploaded logo. Public on purpose: it appears in emailed invoices and quotes. */
export async function GET(_req: Request, { params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  if (!/^[a-z0-9]{10,40}$/i.test(orgId) || !photoStorageConfigured()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  for (const [ext, type] of [["png", "image/png"], ["jpg", "image/jpeg"]] as const) {
    try {
      const bytes = await downloadPhoto(`${orgId}/logo.${ext}`);
      return new NextResponse(bytes, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=3600" } });
    } catch {
      /* try the next type */
    }
  }
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
