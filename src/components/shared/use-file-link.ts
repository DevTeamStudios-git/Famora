"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { saveLink } from "@/lib/save-link";
import { useT } from "@/lib/i18n/client";
import { openSharedFile } from "@/server/actions/shared";

/** Downloads a post's file, or one of its earlier versions. */
export function useDownload() {
  const t = useT();
  return useCallback(
    async (id: string, versionId?: string) => {
      const result = await openSharedFile({ id, mode: "download", versionId }).catch(() => null);
      if (!result?.ok) return void toast.error(t(result?.error ?? "The file could not be opened. Please try again."));
      saveLink(result.data.url);
    },
    [t],
  );
}
