import Link from "next/link";
import { Hourglass } from "lucide-react";

/** Temporary screen for Playroom routes whose UI lands in a later step. */
export function ComingNext({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-3xl border border-dashed border-border px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-[var(--play-amber-soft)] text-[var(--play-amber)]">
        <Hourglass className="size-6" aria-hidden />
      </span>
      <h1 className="text-lg font-medium">{title}</h1>
      <p className="text-sm text-muted-foreground">{body}</p>
      <Link href="/games" className="text-sm font-medium text-primary hover:underline">
        Back to Playroom
      </Link>
    </div>
  );
}
