import { cancelSharedDraft, checkSharedUpload, createSharedUpload, type SharedDraftView } from "@/server/actions/shared";
import { putFile } from "@/lib/put-file";

/** `message` is a text key, ready for t(). */
export class ShareError extends Error {}

export type UploadStage = { stage: "uploading"; percent: number } | { stage: "checking" };

/**
 * Sends one file straight to private storage, then has the server check it.
 * Aborting stops the transfer and removes whatever had arrived.
 */
export async function uploadSharedFile(
  file: File,
  { signal, onStage }: { signal: AbortSignal; onStage: (stage: UploadStage) => void },
): Promise<SharedDraftView> {
  onStage({ stage: "uploading", percent: 0 });
  const failed = () => new ShareError("The file could not be uploaded. Please try again.");
  const ticket = await createSharedUpload({ fileName: file.name, size: file.size }).catch(() => {
    throw failed();
  });
  if (!ticket.ok) throw new ShareError(ticket.error);
  const { draftId, signedUrl, contentType } = ticket.data;
  try {
    signal.throwIfAborted();
    await putFile(signedUrl, file, contentType, signal, (percent) => onStage({ stage: "uploading", percent }));
    onStage({ stage: "checking" });
    const checked = await checkSharedUpload(draftId).catch(() => {
      throw new ShareError("The file could not be checked. Please try again.");
    });
    signal.throwIfAborted();
    if (!checked.ok) throw new ShareError(checked.error);
    return checked.data;
  } catch (error) {
    discardDraft(draftId);
    if (signal.aborted || error instanceof ShareError) throw error;
    throw failed();
  }
}

/** Best effort: the server also clears abandoned uploads after a day. */
export const discardDraft = (draftId: string) => void cancelSharedDraft(draftId).catch(() => {});
