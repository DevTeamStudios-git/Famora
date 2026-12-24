"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

/** A file on the whole screen, with its name, a download and a way back. */
export function FullScreen({
  title,
  detail,
  onClose,
  onDownload,
  actions,
  onKeyDown,
  children,
}: {
  title: string;
  detail?: string;
  onClose: () => void;
  onDownload: () => void;
  actions?: React.ReactNode;
  onKeyDown?: (event: React.KeyboardEvent) => void;
  children: React.ReactNode;
}) {
  const t = useT();
  // React passes events up to the message, whose long press opens its menu.
  const keep = (event: React.SyntheticEvent) => event.stopPropagation();
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
          onTouchStart={keep}
          onContextMenu={keep}
          className="fixed inset-0 z-50 flex flex-col bg-background focus:outline-none"
        >
          <div className="flex min-h-14 items-center gap-1 border-b px-2 sm:px-4">
            <div className="min-w-0 flex-1 px-1">
              <DialogPrimitive.Title className="truncate text-sm font-medium">{title}</DialogPrimitive.Title>
              {detail ? <p className="truncate text-xs text-muted-foreground">{detail}</p> : null}
            </div>
            {actions}
            <Button type="button" variant="ghost" size="icon" onClick={onDownload} aria-label={t("Download {title}", { title })}>
              <Download aria-hidden />
            </Button>
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={t("Close")}>
                <X aria-hidden />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div className="relative min-h-0 flex-1">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
