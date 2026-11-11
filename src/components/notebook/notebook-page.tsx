import { loadNotebook } from "@/server/queries/notebook";
import { NotebookWorkspace } from "@/components/notebook/notebook-workspace";
import type { NotebookScope } from "@/lib/notebook";

export async function NotebookPage({ scope }: { scope: NotebookScope }) {
  try { return <NotebookWorkspace initialData={await loadNotebook(scope)} />; }
  catch (error) {
    if (!(error instanceof Error) || !["This tool is disabled for your family.", "You do not have permission to do this."].includes(error.message)) throw error;
    return <div className="rounded-2xl border p-6"><h1 className="text-xl font-semibold">Notebook unavailable</h1><p className="mt-2 text-muted-foreground">{error.message}</p></div>;
  }
}
