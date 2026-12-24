"use client";

import { Download, FileSpreadsheet, FileText, Presentation, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Trouble } from "@/components/chat/files/use-chat-file";
import { typeLabel } from "@/lib/chat/files";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/** Why a file isn't showing, with what can be done about it. */
export function TroubleNote({
  trouble,
  onRetry,
  onDownload,
  className,
}: {
  trouble: Trouble;
  onRetry: () => void;
  onDownload?: () => void;
  className?: string;
}) {
  const t = useT();
  return (
    <div role="alert" className={cn("space-y-2 text-xs text-muted-foreground", className)}>
      <p>
        {trouble === "link"
          ? t("The file could not be opened. Please try again.")
          : t("This browser can't play or show this file. You can still download it.")}
      </p>
      <div className="flex flex-wrap gap-2">
        {trouble === "link" || !onDownload ? (
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            <RotateCcw aria-hidden /> {t("Try again")}
          </Button>
        ) : null}
        {onDownload ? (
          <Button type="button" size="sm" variant="outline" onClick={onDownload}>
            <Download aria-hidden /> {t("Download")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** "DOCX" and such, on a tile. */
export function TypeTile({ name, className }: { name: string; className?: string }) {
  const label = typeLabel(name);
  const Icon = /^XLS/.test(label) ? FileSpreadsheet : /^PPT/.test(label) ? Presentation : FileText;
  return (
    <span
      aria-hidden
      className={cn("flex size-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg bg-muted text-muted-foreground", className)}
    >
      <Icon className="size-4" />
      <span className="text-[10px] font-medium leading-none">{label}</span>
    </span>
  );
}
