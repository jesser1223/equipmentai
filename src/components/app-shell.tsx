"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import {
  BarChart3, Calendar, ClipboardList, FileText, LayoutDashboard, LogOut, Menu, Moon, Package, Quote, Receipt,
  Settings, ShieldCheck, Sparkles, Sun, Truck, Users, X, type LucideIcon,
} from "lucide-react";
import { rememberTimeZone } from "@/lib/day-input";

type NavItem = { href: string; label: string; icon: LucideIcon };

const SECTIONS: { title?: string; items: NavItem[] }[] = [
  { items: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/assistant", label: "AI Assistant", icon: Sparkles },
  ] },
  { title: "Operations", items: [
    { href: "/schedule", label: "Schedule", icon: Calendar },
    { href: "/equipment", label: "Equipment", icon: Truck },
    { href: "/maintenance", label: "Maintenance", icon: ClipboardList },
    { href: "/utilization", label: "Utilization", icon: BarChart3 },
  ] },
  { title: "Sales & billing", items: [
    { href: "/customers", label: "Customers", icon: Users },
    { href: "/quotes", label: "Quotes", icon: Quote },
    { href: "/invoices", label: "Invoices", icon: FileText },
    { href: "/supplies", label: "Supplies", icon: Package },
  ] },
  { title: "Account", items: [
    { href: "/settings", label: "Company settings", icon: Settings },
    { href: "/billing", label: "Plan & billing", icon: Receipt },
  ] },
];

const TITLES: Record<string, string> = {
  dashboard: "Dashboard", assistant: "AI Assistant", schedule: "Schedule", equipment: "Equipment", maintenance: "Maintenance",
  utilization: "Utilization", customers: "Customers", quotes: "Quotes", invoices: "Invoices", supplies: "Supplies",
  settings: "Company settings", billing: "Plan & billing", admin: "Companies",
};

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  const { data: session } = useSession();
  const user = session?.user as any;
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [trial, setTrial] = useState<{ daysRemaining: number | null; subscriptionStatus?: string | null } | null>(null);

  // The app has its own theme setting (light unless the user picks dark); the marketing site keeps its own.
  useLayoutEffect(() => {
    const appDark = localStorage.getItem("app-theme") === "dark";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(appDark);
    document.documentElement.classList.toggle("dark", appDark);
    rememberTimeZone();
    return () => {
      document.documentElement.classList.toggle("dark", (localStorage.getItem("theme") || "dark") === "dark");
    };
  }, []);

  // Trial days left: refreshed on every page change and right after an admin edits a plan.
  useEffect(() => {
    const refresh = () =>
      fetch("/api/billing/status", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setTrial(d))
        .catch(() => {});
    refresh();
    window.addEventListener("billing-changed", refresh);
    return () => window.removeEventListener("billing-changed", refresh);
  }, [pathname]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [pathname]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("app-theme", next ? "dark" : "light");
  };

  const sections = user?.isOwner
    ? [...SECTIONS, { title: "Platform", items: [{ href: "/admin", label: "Companies", icon: ShieldCheck }] }]
    : SECTIONS;
  const section = pathname.split("/")[1] || "dashboard";
  const title = TITLES[section] || "EquipmentAI";
  const displayName = user?.name || user?.email?.split("@")[0] || "Account";
  const initials = displayName.split(" ").map((p: string) => p[0]).join("").slice(0, 2).toUpperCase();
  const trialing = trial?.subscriptionStatus === "trialing" && trial.daysRemaining != null;

  return (
    <div className="app-shell flex min-h-screen bg-background text-foreground">
      {open && <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setOpen(false)} aria-hidden />}

      <aside
        className={`app-sidebar fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-sidebar transition-transform duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Main navigation"
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-border px-4">
          <Link href="/dashboard" className="flex items-center gap-3">
            <BrandMark size={36} />
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight">EquipmentAI</div>
              <div className="max-w-[150px] truncate text-[11px] text-muted-foreground">{user?.organizationName || "Fleet management"}</div>
            </div>
          </Link>
          <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 hover:bg-foreground/5 md:hidden" aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto p-3">
          {sections.map((s, i) => (
            <div key={s.title || i}>
              {s.title && <div className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/80">{s.title}</div>}
              <div className="space-y-0.5">
                {s.items.map((item) => {
                  const active = isActive(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                        active ? "bg-white/[0.08] font-semibold text-foreground" : "font-medium text-muted hover:bg-foreground/5 hover:text-foreground"
                      }`}
                    >
                      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-accent" aria-hidden />}
                      <item.icon className={`h-4 w-4 shrink-0 ${active ? "text-accent" : ""}`} />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-border p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/20 text-xs font-semibold text-accent">{initials}</div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium">{displayName}</div>
              <div className="truncate text-[11px] text-muted-foreground">{user?.email}</div>
            </div>
            <button onClick={() => signOut({ callbackUrl: "/login" })} className="rounded-lg p-2 text-muted hover:bg-foreground/5 hover:text-foreground" aria-label="Sign out" title="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/85 px-3 backdrop-blur md:h-16 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button onClick={() => setOpen(true)} className="rounded-lg p-2 hover:bg-foreground/5 md:hidden" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-sm font-semibold md:hidden">{title}</span>
            <span className="hidden truncate text-sm font-semibold md:inline">{user?.organizationName || "EquipmentAI"}</span>
            <span className="hidden text-muted-foreground/50 md:inline" aria-hidden>·</span>
            <span className="hidden truncate text-sm text-muted-foreground md:inline">
              {new Date().toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {trialing && (
              <Link
                href="/billing"
                className={`hidden rounded-full border px-3 py-1 text-xs font-medium sm:inline-block ${
                  (trial!.daysRemaining ?? 0) <= 5 ? "border-warning/40 bg-warning/10 text-warning" : "border-border text-muted hover:text-foreground"
                }`}
              >
                Free trial · {trial!.daysRemaining} day{trial!.daysRemaining === 1 ? "" : "s"} left
              </Link>
            )}
            {section !== "assistant" && (
              <Link href="/assistant" className="flex items-center gap-1.5 rounded-lg bg-accent/15 px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent/25">
                <Sparkles className="h-4 w-4" />
                <span className="hidden sm:inline">Ask AI</span>
              </Link>
            )}
            <button onClick={toggleTheme} className="rounded-lg border border-border p-2 hover:bg-foreground/5" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>
        <main className="flex-1 px-3 pb-12 pt-4 sm:px-5 md:px-8 md:pt-6">
          <div className="mx-auto w-full max-w-[1400px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
