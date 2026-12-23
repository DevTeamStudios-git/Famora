"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { openSharedFile } from "@/server/actions/shared";

/** Downloads a post's file, or one of its earlier versions. */
export function useDownload() {
  const t = useT();
  return useCallback(
    async (id: string, versionId?: string) => {
      const result = await openSharedFile({ id, mode: "download", versionId }).catch(() => null);
      if (!result?.ok) return void toast.error(t(result?.error ?? "The file could not be opened. Please try again."));
      // From a hidden frame: following a link makes Firefox drop the page's live
      // connections, and would leave the app if the address had stopped working.
      const frame = document.createElement("iframe");
      frame.hidden = true;
      frame.referrerPolicy = "no-referrer";
      frame.src = result.data.url; // served as an attachment
      document.body.append(frame);
      setTimeout(() => frame.remove(), 60_000);
    },
    [t],
  );
}
