import { auth } from "@/auth.config";
import { NextResponse } from "next/server";
import { accessMessage, canAccessApp } from "@/lib/access";

const PUBLIC = ["/login", "/signup", "/forgot-password", "/reset-password", "/pending", "/denied"];
const MARKETING = ["/features", "/how-it-works", "/pricing", "/terms", "/privacy"];

export default auth((req) => {
  const isLoggedIn = !!req.auth;
  const path = req.nextUrl.pathname;
  const isMarketing = path === "/" || MARKETING.some((p) => path === p || path.startsWith(p + "/"));
  const isPublic = isMarketing || PUBLIC.some((p) => path.startsWith(p)) || path.startsWith("/api/auth") || path.startsWith("/api/signup")
    // JARVIS connection: no browser session; the route itself requires the JARVIS_API_TOKEN bearer secret.
    || path === "/api/jarvis"
    // Company logos: public so they show in emailed invoices and quotes. The route serves images only.
    || path.startsWith("/api/logo/");
  const isOwner = !!(req.auth?.user as any)?.isOwner;
  const isCrew = (req.auth?.user as any)?.role === "crew";

  if (!isLoggedIn && !isPublic) {
    return NextResponse.redirect(new URL("/login", req.nextUrl));
  }

  if (isLoggedIn && (path.startsWith("/login") || path.startsWith("/signup"))) {
    return NextResponse.redirect(new URL(isCrew ? "/crew" : "/dashboard", req.nextUrl));
  }

  // Crew logins (employees) only get the crew app: their own jobs and hours. Everything else is closed to them,
  // and the company APIs check this again on the server.
  if (isLoggedIn && isCrew && !isPublic && !(path === "/crew" || path.startsWith("/crew/") || path.startsWith("/api/crew/"))) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "Your crew login can only see your own jobs." }, { status: 403 });
    return NextResponse.redirect(new URL("/crew", req.nextUrl));
  }
  if (isLoggedIn && !isCrew && (path === "/crew" || path.startsWith("/crew/") || path.startsWith("/api/crew/"))) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "This is for crew logins." }, { status: 403 });
    return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
  }

  // Super-admin gate for /admin pages. Admin APIs enforce this again on the server.
  if (path.startsWith("/admin")) {
    if (!isOwner) {
      return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
    }
  }

  // Block non-approved companies from operational pages and APIs.
  // Owner keeps access so approval cannot lock the owner out.
  if (
    isLoggedIn &&
    !isPublic &&
    !isOwner &&
    !path.startsWith("/admin") &&
    !path.startsWith("/api/admin") &&
    !path.startsWith("/pending") &&
    !path.startsWith("/denied")
  ) {
    const status = (req.auth?.user as any)?.organizationStatus;
    if (!canAccessApp(status, false)) {
      if (path.startsWith("/api/")) {
        return NextResponse.json({ error: accessMessage(status) }, { status: 403 });
      }
      if (status === "Pending") {
        return NextResponse.redirect(new URL("/pending", req.nextUrl));
      }
      return NextResponse.redirect(new URL("/denied", req.nextUrl));
    }
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
