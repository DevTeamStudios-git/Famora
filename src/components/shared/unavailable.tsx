import Link from "next/link";
import { FolderSymlink } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { SharedError } from "@/server/shared/access";

/** A calm page for a missing post, or a section the member can't open. */
export async function SharedUnavailable({ message, back }: { message: string; back: "/" | "/shared" }) {
  const t = await getT();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-3xl border border-dashed border-border px-6 py-16 text-center">
      <FolderSymlink className="size-6 text-muted-foreground" strokeWidth={1.75} aria-hidden />
      <h1 className="text-lg font-medium">{t(message)}</h1>
      <Link href={back} className="text-sm font-medium text-primary hover:underline">
        {back === "/" ? t("Back to home") : t("Back to all posts")}
      </Link>
    </div>
  );
}

/** Splits what the member should be told from real failures (error.tsx). */
export async function sharedOr<T>(load: Promise<T>): Promise<{ data: T } | { message: string }> {
  try {
    return { data: await load };
  } catch (error) {
    if (error instanceof SharedError) return { message: error.message };
    throw error;
  }
}
