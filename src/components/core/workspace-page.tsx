import { Workspace } from "@/components/core/workspace";
import { loadWorkspace } from "@/server/queries/workspace";
import type { ModuleKey } from "@/lib/workspace";
import { getT } from "@/lib/i18n/server";
export async function WorkspacePage({ kind }: { kind: ModuleKey }) {
  const t = await getT();
  let data: Awaited<ReturnType<typeof loadWorkspace>> | null = null;
  let unavailable: string | null = null;
  try {
    data = await loadWorkspace(kind);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "This tool is disabled for your family." ||
        error.message === "You do not have permission to do this.")
    )
      unavailable = error.message;
    else throw error;
  }
  if (unavailable || !data)
    return (
      <div className="max-w-xl space-y-2 rounded-2xl border border-border bg-card p-6">
        <h1 className="text-lg font-medium">{t("Tool unavailable")}</h1>
        <p className="text-sm text-muted-foreground">
          {unavailable ? t(unavailable) : null}
        </p>
      </div>
    );
  return <Workspace kind={kind} {...data} />;
}
