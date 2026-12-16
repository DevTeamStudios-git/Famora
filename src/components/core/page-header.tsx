import { cn } from "@/lib/utils";

type PageHeaderProps = {
  title: string;
  description?: React.ReactNode;
  /** Optional quiet context line shown above the title (sentence case). */
  eyebrow?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
};

/** Page-level heading: one h1, short supporting copy, actions on the right. */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        {eyebrow ? (
          <p className="text-[13px] text-muted-foreground">{eyebrow}</p>
        ) : null}
        <h1 className="text-[26px] font-medium leading-tight sm:text-[28px]">
          {title}
        </h1>
        {description ? (
          <p className="max-w-prose text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

/** Heading for a content group inside a page. */
export function SectionHeader({
  title,
  action,
  className,
  id,
}: {
  title: string;
  action?: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <div
      className={cn("flex items-center justify-between gap-3", className)}
    >
      <h2 id={id} className="text-[15px] font-medium">
        {title}
      </h2>
      {action ? (
        <div className="text-[13px] text-muted-foreground">{action}</div>
      ) : null}
    </div>
  );
}

const statusTone = {
  neutral: "bg-secondary text-secondary-foreground",
  accent: "bg-accent text-accent-foreground",
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-destructive/10 text-destructive",
} as const;

/**
 * Status communicated by text plus a shape marker, never by color alone.
 */
export function StatusLabel({
  tone = "neutral",
  children,
  className,
}: {
  tone?: keyof typeof statusTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium",
        statusTone[tone],
        className,
      )}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full bg-current opacity-80"
      />
      {children}
    </span>
  );
}
