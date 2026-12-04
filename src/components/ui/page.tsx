"use client";

import Link from "next/link";
import { AlertCircle, CheckCircle2, RefreshCw, type LucideIcon } from "lucide-react";

/** Title row used at the top of every app page. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Friendly "nothing here yet" panel with an optional next step. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  href,
  onAction,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: string;
  href?: string;
  onAction?: () => void;
}) {
  const button = "inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90";
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && href && <Link href={href} className={`${button} mt-4`}>{action}</Link>}
      {action && onAction && !href && <button onClick={onAction} className={`${button} mt-4`}>{action}</button>}
    </div>
  );
}

/** Shown when a page's data could not be loaded. */
export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <AlertCircle className="mb-2 h-6 w-6 text-danger" />
      <p className="text-sm font-medium">{message || "We couldn't load this right now."}</p>
      <p className="mt-1 text-xs text-muted-foreground">Check your connection and try again. Your data is safe.</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-foreground/5">
          <RefreshCw className="h-4 w-4" /> Try again
        </button>
      )}
    </div>
  );
}

/** Placeholder rows while a list loads. */
export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 animate-pulse rounded-lg bg-foreground/5" />
      ))}
    </div>
  );
}

/** A short success or error message. Errors are red, never green. */
export function Notice({ message, tone = "success", onClose }: { message: string; tone?: "success" | "error"; onClose?: () => void }) {
  if (!message) return null;
  const error = tone === "error";
  return (
    <div
      role={error ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-lg border px-4 py-2.5 text-sm ${
        error ? "border-danger/30 bg-danger/10 text-danger" : "border-success/30 bg-success/10 text-success"
      }`}
    >
      {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
      <span className="flex-1">{message}</span>
      {onClose && <button onClick={onClose} className="text-xs opacity-70 hover:opacity-100" aria-label="Dismiss">✕</button>}
    </div>
  );
}

/** Decide tone from a message: anything that sounds like a failure is shown as an error. */
export function toneOf(message: string): "success" | "error" {
  return /(could not|couldn't|failed|error|not configured|cannot|can't|invalid|required|missing|denied|not found)/i.test(message) ? "error" : "success";
}

/** A titled card used to group content on a page, with an optional link or button on the right. */
export function Panel({
  title,
  description,
  action,
  children,
  className = "",
  padded = true,
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={`overflow-hidden rounded-xl border border-border bg-card ${className}`}>
      {(title || action) && (
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="shrink-0 text-xs">{action}</div>}
        </div>
      )}
      <div className={padded ? "p-4 sm:p-5" : ""}>{children}</div>
    </section>
  );
}

const STATUS_TONES: Record<string, string> = {
  draft: "bg-foreground/10 text-muted",
  sent: "bg-accent/15 text-accent",
  issued: "bg-accent/15 text-accent",
  scheduled: "bg-accent/15 text-accent",
  "in progress": "bg-warning/15 text-warning",
  "partially paid": "bg-warning/15 text-warning",
  overdue: "bg-danger/15 text-danger",
  declined: "bg-danger/15 text-danger",
  expired: "bg-foreground/10 text-muted-foreground",
  void: "bg-foreground/10 text-muted-foreground",
  cancelled: "bg-foreground/10 text-muted-foreground",
  paid: "bg-success/15 text-success",
  accepted: "bg-success/15 text-success",
  completed: "bg-success/15 text-success",
  invoiced: "bg-success/15 text-success",
};

/** Coloured pill for a record's status (Draft, Sent, Paid, Overdue…). */
export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = status || "—";
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_TONES[s.toLowerCase()] || "bg-foreground/10 text-muted"}`}>
      {s}
    </span>
  );
}
