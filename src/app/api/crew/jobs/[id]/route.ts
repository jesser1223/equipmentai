import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { crewMember } from "@/lib/crew-guard";
import { readHours } from "@/lib/crew";
import { jobDays } from "@/lib/crew-db";

/** A crew member logs their own hours (and a short note) on one of their jobs. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await crewMember();
  if ("error" in r) return r.error;
  const { employee } = r;
  const { id } = await params;

  const row = await prisma.jobCrew.findFirst({
    where: { jobId: id, employeeId: employee.id, job: { organizationId: employee.organizationId } },
    include: { job: { select: { status: true, startDate: true, endDate: true, invoice: { select: { id: true } } } } },
  });
  if (!row) return NextResponse.json({ error: "That job isn't one of yours." }, { status: 404 });
  if (row.job.status === "Completed" || row.job.invoice) {
    return NextResponse.json({ error: "This job is already finished. Ask the office if your hours need changing." }, { status: 409 });
  }

  const body = await req.json().catch(() => ({}));
  const h = readHours(body.hours, jobDays(row.job.startDate, row.job.endDate));
  if (!h.ok) return NextResponse.json({ error: h.error }, { status: 400 });
  const note = String(body.note ?? "").trim().slice(0, 500) || null;

  const saved = await prisma.jobCrew.update({
    where: { id: row.id },
    data: { hours: h.hours, crewNote: note, hoursLoggedAt: h.hours == null ? null : new Date() },
    select: { hours: true, crewNote: true, hoursLoggedAt: true },
  });
  return NextResponse.json({ myHours: saved.hours, myNote: saved.crewNote, loggedAt: saved.hoursLoggedAt });
}
