import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

/** Turn off someone's crew login: signs them out everywhere and makes the old password and links useless. */
export async function closeLogin(userId: string) {
  const passwordHash = await bcrypt.hash(randomBytes(24).toString("hex"), 10);
  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 }, passwordHash } }),
  ]);
}
