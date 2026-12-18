import Link from "next/link";
import { Gamepad2 } from "lucide-react";

/** Shown when the games feature is off or the member lacks access. */
export function PlayroomUnavailable({ message }: { message: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-3xl border border-dashed border-border px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Gamepad2 className="size-6" aria-hidden />
      </span>
      <h1 className="text-lg font-medium">Playroom isn&apos;t available</h1>
      <p className="text-sm text-muted-foreground">{message}</p>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        Back to home
      </Link>
    </div>
  );
}
