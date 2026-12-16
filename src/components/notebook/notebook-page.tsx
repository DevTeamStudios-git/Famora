import { loadNotebook } from "@/server/queries/notebook";
import { NotebookWorkspace } from "@/components/notebook/notebook-workspace";
import type { NotebookScope } from "@/lib/notebook";

const UNAVAILABLE = [
  "This tool is disabled for your family.",
  "You do not have permission to do this.",
];

export async function NotebookPage({ scope }: { scope: NotebookScope }) {
  let data: Awaited<ReturnType<typeof loadNotebook>> | null = null;
  let unavailable = "";
  try {
    data = await loadNotebook(scope);
  } catch (error) {
    if (!(error instanceof Error) || !UNAVAILABLE.includes(error.message))
      throw error;
    unavailable = error.message;
  }
  if (!data)
    return (
      <div className="max-w-xl space-y-2 rounded-2xl border border-border bg-card p-6">
        <h1 className="text-lg font-medium">Notebook unavailable</h1>
        <p className="text-sm text-muted-foreground">{unavailable}</p>
      </div>
    );
  return <NotebookWorkspace initialData={data} />;
}
