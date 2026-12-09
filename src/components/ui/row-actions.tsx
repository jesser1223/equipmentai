"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MoreHorizontal, type LucideIcon } from "lucide-react";

export type MenuItem = {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  href?: string;
  /** Opens in a new tab (for PDFs). */
  external?: boolean;
  danger?: boolean;
  /** Leave out of the menu (keeps call sites tidy). */
  hidden?: boolean;
};

/** Shared button looks, so every page matches. */
export const btn = {
  primary: "inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50",
  secondary: "inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-foreground/5 disabled:opacity-50",
  pagePrimary: "inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground shadow-sm hover:opacity-90 disabled:opacity-50",
  pageSecondary: "inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-foreground/5 disabled:opacity-50",
};

/**
 * The actions at the end of a row: the one thing you'd most likely do next as a button, and everything else
 * tucked into a "More" menu, so rows stay calm and readable.
 */
export function RowActions({ primary, items, label = "More actions" }: { primary?: React.ReactNode; items: MenuItem[]; label?: string }) {
  const visible = items.filter((i) => !i.hidden);
  return (
    <div className="flex items-center justify-end gap-2">
      {primary}
      {visible.length > 0 && <MoreMenu items={visible} label={label} />}
    </div>
  );
}

/** A "⋯" button that opens a small menu. Positioned on screen so table scrolling never clips it. */
export function MoreMenu({ items, label = "More actions" }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number; up: boolean }>({ top: 0, right: 0, up: false });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "mousedown" && (menuRef.current?.contains(e.target as Node) || buttonRef.current?.contains(e.target as Node))) return;
      setOpen(false);
      if (e.type === "keydown") buttonRef.current?.focus();
    };
    const hide = () => setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
    };
  }, [open]);

  const toggle = () => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (r) {
      const up = window.innerHeight - r.bottom < 48 + items.length * 36;
      setPos({ top: up ? r.top - 4 : r.bottom + 4, right: window.innerWidth - r.right, up });
    }
    setOpen((o) => !o);
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") || []);
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };

  const itemClass = (danger?: boolean) =>
    `flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm outline-none ${
      danger ? "text-danger hover:bg-danger/10 focus:bg-danger/10" : "hover:bg-foreground/5 focus:bg-foreground/5"
    }`;

  const normal = items.filter((i) => !i.danger);
  const dangerous = items.filter((i) => i.danger);

  const render = (item: MenuItem) => {
    const content = (
      <>
        {item.icon ? <item.icon className="h-4 w-4 shrink-0 opacity-70" /> : <span className="w-4" />}
        {item.label}
      </>
    );
    if (item.href) {
      return item.external ? (
        <a key={item.label} role="menuitem" href={item.href} target="_blank" rel="noreferrer" className={itemClass(item.danger)} onClick={() => setOpen(false)}>{content}</a>
      ) : (
        <Link key={item.label} role="menuitem" href={item.href} className={itemClass(item.danger)} onClick={() => setOpen(false)}>{content}</Link>
      );
    }
    return (
      <button key={item.label} role="menuitem" type="button" className={itemClass(item.danger)} onClick={() => { setOpen(false); item.onClick?.(); }}>
        {content}
      </button>
    );
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className={`rounded-lg p-1.5 text-muted transition-colors hover:bg-foreground/5 hover:text-foreground ${open ? "bg-foreground/5 text-foreground" : ""}`}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          onKeyDown={onMenuKey}
          style={{ position: "fixed", right: pos.right, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}
          className="z-[60] min-w-[190px] rounded-xl border border-border bg-card p-1 text-foreground shadow-xl"
        >
          {normal.map(render)}
          {dangerous.length > 0 && normal.length > 0 && <div className="my-1 h-px bg-border" />}
          {dangerous.map(render)}
        </div>
      )}
    </>
  );
}
