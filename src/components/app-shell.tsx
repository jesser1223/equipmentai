"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import {
  BarChart3, Calendar, HardHat, CalendarPlus, ClipboardList, FilePlus2, FileText, LayoutDashboard, LogOut, Menu, Moon, Package, Plus,
  Quote, Receipt, Settings, ShieldCheck, Sparkles, Sun, Truck, UserPlus, Users, X, type LucideIcon,
} from "lucide-react";
import { rememberTimeZone } from "@/lib/day-input";
import { TRIAL_DAYS } from "@/lib/trial";

type CountKey = "schedule" | "invoices" | "maintenance";
type NavItem = { href: string; label: string; icon: LucideIcon; count?: CountKey };

const SECTIONS: { title?: string; items: NavItem[] }[] = [
  { items: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/assistant", label: "AI Assistant", icon: Sparkles },
  ] },
  { title: "Operations", items: [
    { href: "/schedule", label: "Schedule", icon: Calendar, count: "schedule" },
    { href: "/equipment", label: "Equipment", icon: Truck },
    { href: "/employees", label: "Employees", icon: HardHat },
    { href: "/maintenance", label: "Maintenance", icon: ClipboardList, count: "maintenance" },
    { href: "/utilization", label: "Utilization", icon: BarChart3 },
  ] },
  { title: "Sales & billing", items: [
    { href: "/customers", label: "Customers", icon: Users },
    { href: "/quotes", label: "Quotes", icon: Quote },
    { href: "/invoices", label: "Invoices", icon: FileText, count: "invoices" },
    { href: "/supplies", label: "Supplies", icon: Package },
  ] },
];

const ACCOUNT: NavItem[] = [
  { href: "/settings", label: "Company settings", icon: Settings },
  { href: "/billing", label: "Plan & billing", icon: Receipt },
];

/** The "+ New" menu: each opens the right form straight away. */
const CREATE: NavItem[] = [
  { href: "/schedule?new=1", label: "Job", icon: CalendarPlus },
  { href: "/quotes?new=1", label: "Quote", icon: FilePlus2 },
  { href: "/customers?new=1", label: "Customer", icon: UserPlus },
  { href: "/equipment?new=1", label: "Machine", icon: Truck },
  { href: "/employees?new=1", label: "Employee", icon: HardHat },
];

/** What each badge means, for its tooltip and screen readers. Invoices and service are warnings; jobs today is neutral. */
const COUNT_INFO: Record<CountKey, { label: (n: number) => string; tone: "neutral" | "warn" | "alert" }> = {
  schedule: { label: (n) => `${n} job${n === 1 ? "" : "s"} today`, tone: "neutral" },
  maintenance: { label: (n) => `${n} machine${n === 1 ? "" : "s"} overdue for service`, tone: "warn" },
  invoices: { label: (n) => `${n} overdue invoice${n === 1 ? "" : "s"}`, tone: "alert" },
};
const TONE = {
  neutral: "bg-white/10 text-white/80",
  warn: "bg-[#fbbf24]/15 text-[#fcd34d]",
  alert: "bg-[#f87171]/15 text-[#fca5a5]",
};

const TITLES: Record<string, string> = {
  dashboard: "Dashboard", assistant: "AI Assistant", schedule: "Schedule", equipment: "Equipment", employees: "Employees", maintenance: "Maintenance",
  utilization: "Utilization", customers: "Customers", quotes: "Quotes", invoices: "Invoices", supplies: "Supplies",
  settings: "Company settings", billing: "Plan & billing", admin: "Companies",
};

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

function NavLink({ item, pathname, count }: { item: NavItem; pathname: string; count?: number }) {
  const active = isActive(pathname, item.href);
  const info = item.count && count ? COUNT_INFO[item.count] : null;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`group flex items-center gap-3 rounded-lg px-2.5 py-[7px] text-[13.5px] transition-colors ${
        active ? "bg-white/[0.08] font-semibold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.04)]" : "font-medium text-muted hover:bg-white/[0.04] hover:text-white"
      }`}
    >
      <item.icon className={`h-[17px] w-[17px] shrink-0 ${active ? "text-accent" : "text-muted-foreground group-hover:text-muted"}`} strokeWidth={1.9} />
      <span className="flex-1 truncate">{item.label}</span>
      {info && count ? (
        <span className={`min-w-[20px] rounded-full px-1.5 py-px text-center text-[11px] font-semibold tabular-nums ${TONE[info.tone]}`} title={info.label(count)}>
          {count}
          <span className="sr-only"> ({info.label(count)})</span>
        </span>
      ) : null}
    </Link>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  const { data: session } = useSession();
  const user = session?.user as any;
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const createRef = useRef<HTMLDivElement>(null);
  const [dark, setDark] = useState(false);
  const [trial, setTrial] = useState<{ daysRemaining: number | null; subscriptionStatus?: string | null } | null>(null);
  const [counts, setCounts] = useState<Partial<Record<CountKey, number>>>({});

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

  // Trial days left and the sidebar badges: refreshed on every page change, and right after an admin edits a plan.
  useEffect(() => {
    const refresh = () => {
      fetch("/api/billing/status", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setTrial(d))
        .catch(() => {});
      fetch("/api/nav-counts", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setCounts(d))
        .catch(() => {});
    };
    refresh();
    window.addEventListener("billing-changed", refresh);
    return () => window.removeEventListener("billing-changed", refresh);
  }, [pathname]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
    setCreateOpen(false);
  }, [pathname]);

  // Close the "+ New" menu on a click outside it or Escape.
  useEffect(() => {
    if (!createOpen) return;
    const onDown = (e: MouseEvent) => { if (!createRef.current?.contains(e.target as Node)) setCreateOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setCreateOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [createOpen]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("app-theme", next ? "dark" : "light");
  };

  const account = user?.isOwner ? [...ACCOUNT, { href: "/admin", label: "Companies", icon: ShieldCheck }] : ACCOUNT;
  const section = pathname.split("/")[1] || "dashboard";
  const title = TITLES[section] || "EquipmentAI";
  const displayName = user?.name || user?.email?.split("@")[0] || "Account";
  const initials = displayName.split(" ").map((p: string) => p[0]).join("").slice(0, 2).toUpperCase();
  const trialing = trial?.subscriptionStatus === "trialing" && trial.daysRemaining != null;
  const daysLeft = trial?.daysRemaining ?? 0;

  return (
    <div className="app-shell flex min-h-screen bg-background text-foreground">
      {open && <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setOpen(false)} aria-hidden />}

      <aside
        className={`app-sidebar fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-sidebar transition-transform duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Main navigation"
      >
        {/* Company */}
        <div className="flex h-16 shrink-0 items-center justify-between px-4">
          <Link href="/dashboard" className="flex min-w-0 items-center gap-3">
            <BrandMark size={34} />
            <div className="min-w-0 leading-tight">
              <div className="text-[15px] font-semibold tracking-tight text-white">EquipmentAI</div>
              <div className="truncate text-[11.5px] text-muted-foreground">{user?.organizationName || "Fleet management"}</div>
            </div>
          </Link>
          <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 hover:bg-white/5 md:hidden" aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* + New */}
        <div ref={createRef} className="relative shrink-0 px-3 pb-2">
          <button
            onClick={() => setCreateOpen((v) => !v)}
            aria-expanded={createOpen}
            aria-haspopup="menu"
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-foreground shadow-sm transition hover:brightness-105"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} /> New
          </button>
          {createOpen && (
            <div role="menu" className="absolute inset-x-3 top-full z-10 mt-1 overflow-hidden rounded-lg border border-white/10 bg-[#1d2027] p-1 shadow-xl shadow-black/40">
              {CREATE.map((c) => (
                <Link key={c.href} href={c.href} role="menuitem" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-white/90 hover:bg-white/[0.07]">
                  <c.icon className="h-4 w-4 text-muted-foreground" /> {c.label}
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Main pages */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
          {SECTIONS.map((s, i) => (
            <div key={s.title || i}>
              {s.title && <div className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">{s.title}</div>}
              <div className="space-y-px">
                {s.items.map((item) => (
                  <NavLink key={item.href} item={item} pathname={pathname} count={item.count ? counts[item.count] : undefined} />
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Account, trial and user */}
        <div className="shrink-0 space-y-2 border-t border-border px-3 pb-3 pt-2">
          <div className="space-y-px">
            {account.map((item) => <NavLink key={item.href} item={item} pathname={pathname} />)}
          </div>

          {trialing && (
            <Link href="/billing" className="block rounded-lg border border-white/[0.07] bg-white/[0.03] p-3 transition hover:bg-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Free trial</span>
                <span className={daysLeft <= 5 ? "font-semibold text-[#fcd34d]" : "text-muted"}>{daysLeft} day{daysLeft === 1 ? "" : "s"} left</span>
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(4, Math.min(100, ((TRIAL_DAYS - daysLeft) / TRIAL_DAYS) * 100))}%` }} />
              </div>
              <div className="mt-2 text-[11.5px] font-medium text-accent">Choose a plan →</div>
            </Link>
          )}

          <div className="flex items-center gap-2.5 rounded-lg px-1.5 pt-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#fbbf24] to-[#f59e0b] text-xs font-bold text-[#1a1405]">{initials}</div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[13px] font-medium text-white">{displayName}</div>
              <div className="truncate text-[11px] text-muted-foreground">{user?.email}</div>
            </div>
            <button onClick={() => signOut({ callbackUrl: "/login" })} className="rounded-lg p-2 text-muted-foreground hover:bg-white/5 hover:text-white" aria-label="Sign out" title="Sign out">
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
            {/* On phones the sidebar is hidden, so the trial notice stays up here. */}
            {trialing && (
              <Link
                href="/billing"
                className={`rounded-full border px-3 py-1 text-xs font-medium md:hidden ${
                  daysLeft <= 5 ? "border-warning/40 bg-warning/10 text-warning" : "border-border text-muted hover:text-foreground"
                }`}
              >
                Trial · {daysLeft}d left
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
