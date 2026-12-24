"use client";

import * as React from "react";
import { STATUS_LABELS, statusLine, type StatusState } from "@/lib/status/status";
import { useMemberStatus } from "@/components/status/status-provider";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const COLORS: Record<StatusState, string> = {
  ONLINE: "text-success",
  AVAILABLE: "text-success",
  BUSY: "text-destructive",
  DND: "text-destructive",
  AWAY: "text-warning",
  OFFLINE: "text-muted-foreground",
};

/** Each state has its own shape, so it never depends on colour. */
export function StatusDot({ state, className, label = true }: { state: StatusState; className?: string; label?: boolean }) {
  const t = useT();
  const name = t(STATUS_LABELS[state]);
  const mark = { fill: "none", stroke: "var(--card)", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn("size-3! shrink-0", COLORS[state], className)}
      {...(label ? { role: "img", "aria-label": name } : { "aria-hidden": true })}
      data-status={state}
    >
      {label ? <title>{name}</title> : null}
      {state === "OFFLINE" ? (
        <circle cx="8" cy="8" r="6" fill="var(--card)" stroke="currentColor" strokeWidth="3" />
      ) : (
        <circle cx="8" cy="8" r="8" fill="currentColor" />
      )}
      {state === "AVAILABLE" ? <path d="M4.5 8.3 7 10.7l4.5-5" {...mark} /> : null}
      {state === "BUSY" ? <circle cx="8" cy="8" r="2.5" fill="var(--card)" /> : null}
      {state === "DND" ? <path d="M4.5 8h7" {...mark} strokeWidth={2.5} /> : null}
      {state === "AWAY" ? <path d="M8 4v4.2l2.8 1.8" {...mark} /> : null}
    </svg>
  );
}

/** An avatar with a status in its corner. */
export function WithStatus({ state, className, children }: { state: StatusState | null; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {children}
      {state ? (
        <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-card p-0.5">
          <StatusDot state={state} />
        </span>
      ) : null}
    </span>
  );
}

export function MemberStatus({ memberId, className, children }: { memberId?: string | null; className?: string; children: React.ReactNode }) {
  return (
    <WithStatus state={useMemberStatus(memberId)?.state ?? null} className={className}>
      {children}
    </WithStatus>
  );
}

/** "Busy · 🎧 Studying", or the fallback while nothing is known. */
export function MemberStatusText({ memberId, fallback = null }: { memberId: string; fallback?: React.ReactNode }) {
  const t = useT();
  const status = useMemberStatus(memberId);
  return status ? <>{statusLine(t(STATUS_LABELS[status.state]), status)}</> : fallback;
}
