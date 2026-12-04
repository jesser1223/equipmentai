import { auth } from "@/auth";
import { isConfiguredOwner } from "@/lib/owner";

/** The signed-in platform owner, or null for anyone else. */
export async function requireOwner() {
  const session = await auth();
  const user = session?.user as any;
  if (!user?.id || !isConfiguredOwner(user.id, user.email)) return null;
  return { session, userId: user.id as string };
}
