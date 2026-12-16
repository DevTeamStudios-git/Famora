import { cn } from "@/lib/utils";

/**
 * Flat Famora mark: an ink "F" set on a small index card with a single
 * page-tab notch. No gradient, glow or shadow.
 */
export function FamoraMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-[15px] font-semibold text-primary-foreground",
        className,
      )}
    >
      F
      <span className="absolute -right-px top-1.5 h-2.5 w-[3px] rounded-l-sm bg-background" />
    </span>
  );
}
