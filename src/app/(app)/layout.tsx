import { AppShell } from "@/components/app-shell";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { canAccessApp } from "@/lib/access";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const user = session?.user as any;
  if (user && !canAccessApp(user.organizationStatus, !!user.isOwner)) {
    redirect(user.organizationStatus === "Pending" ? "/pending" : "/denied");
  }

  return <AppShell>{children}</AppShell>;
}
