import NextAuth from "next-auth";
import { isConfiguredOwner } from "@/lib/owner";

// Lightweight auth config for middleware (no Prisma/bcrypt)
export const { auth } = NextAuth({
  providers: [],
  session: { strategy: "jwt" },
  callbacks: {
    async jwt({ token }) {
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.sub;
        (session.user as any).organizationId = token.organizationId;
        (session.user as any).organizationStatus = token.organizationStatus;
        (session.user as any).role = token.role === "crew" ? "crew" : "admin";
        // Checked live against the owner settings, so a change takes effect without signing in again.
        (session.user as any).isOwner = isConfiguredOwner(token.sub, token.email as string | undefined);
      }
      return session;
    },
  },
});
