import { notebookAccess } from "@/server/notebook-access";
import { NotebookWorkspace } from "@/components/notebook/notebook-workspace";
import type { NotebookScope } from "@/lib/notebook";
import { getT } from "@/lib/i18n/server";

const UNAVAILABLE = [
  "This tool is disabled for your family.",
  "You do not have permission to do this.",
];

export async function NotebookPage({ scope }: { scope: NotebookScope }) {
  const t = await getT();
  // The notes themselves never travel in the page: a copy of it is kept for
  // offline use, and a note locked later must not still be readable there.
  let userId = "";
  let unavailable = "";
  try {
    userId = (await notebookAccess(scope)).user.id;
  } catch (error) {
    if (!(error instanceof Error) || !UNAVAILABLE.includes(error.message))
      throw error;
    unavailable = error.message;
  }
  if (!userId)
    return (
      <div className="max-w-xl space-y-2 rounded-2xl border border-border bg-card p-6">
        <h1 className="text-lg font-medium">{t("Notebook unavailable")}</h1>
        <p className="text-sm text-muted-foreground">{t(unavailable)}</p>
      </div>
    );
  return <NotebookWorkspace key={userId} userId={userId} scope={scope} />;
}
