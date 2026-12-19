import { cn } from "@/lib/utils";

/** The Famora logo: the "F" leaf with the family inside, on its dark tile. */
export function FamoraMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny static logo
    <img
      src="/famora-logo.png"
      alt=""
      aria-hidden
      width={32}
      height={32}
      className={cn("size-8 shrink-0 select-none", className)}
    />
  );
}
