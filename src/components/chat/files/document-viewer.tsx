"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullScreen } from "@/components/chat/files/full-screen";
import { TroubleNote } from "@/components/chat/files/parts";
import { useDownloadFile } from "@/components/chat/files/use-chat-file";
import { Markdown } from "@/components/shared/markdown";
import { viewOf } from "@/lib/chat/files";
import { decodeSharedText } from "@/lib/shared/text";
import { useT } from "@/lib/i18n/client";
import { openChatFile } from "@/server/actions/attachments";
import type { ChatAttachment } from "@/server/queries/chat";

/** Shown at first, and added by each "Show more". Keeps big files smooth. */
const CHARACTERS = 100_000;

type Loaded = { url: string; text: string | null };

async function open(file: ChatAttachment): Promise<Loaded> {
  // Always a fresh address: this one may have come an hour ago.
  const result = await openChatFile(file.id);
  if (!result.ok) throw new Error(result.error);
  const { url } = result.data;
  if (viewOf(file.mimeType) === "pdf") return { url, text: null };
  const response = await fetch(url, { referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`Status ${response.status}`);
  return { url, text: decodeSharedText(new Uint8Array(await response.arrayBuffer())) };
}

/** Reads a PDF, a text or a Markdown file on the whole screen. */
export function DocumentViewer({ file, detail, onClose }: { file: ChatAttachment; detail?: string; onClose: () => void }) {
  const t = useT();
  const download = useDownloadFile(file.id);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | "failed" | null>(null);
  useEffect(() => {
    let live = true;
    open(file).then(
      (value) => live && setLoaded(value),
      () => live && setLoaded("failed"),
    );
    return () => {
      live = false;
    };
    // The file of an attachment never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id, attempt]);

  return (
    <FullScreen
      title={file.fileName}
      detail={detail}
      onClose={onClose}
      onDownload={() => void download()}
      actions={
        loaded && loaded !== "failed" && loaded.text === null ? (
          <Button variant="ghost" size="icon" asChild>
            <a href={loaded.url} target="_blank" rel="noopener noreferrer" aria-label={t("Open in a new tab")}>
              <ExternalLink aria-hidden />
            </a>
          </Button>
        ) : null
      }
    >
      {loaded === null ? (
        <p role="status" className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {t("Loading…")}
        </p>
      ) : loaded === "failed" ? (
        <TroubleNote
          trouble="link"
          onRetry={() => {
            setLoaded(null);
            setAttempt((n) => n + 1);
          }}
          onDownload={() => void download()}
          className="mx-auto max-w-sm p-8"
        />
      ) : loaded.text === null ? (
        navigator.pdfViewerEnabled === false ? (
          // Phones without a built-in viewer open it in another tab.
          <div className="flex flex-col items-center gap-4 p-8 text-center text-sm text-muted-foreground">
            <p>{t("This browser can't show PDF files here.")}</p>
            <Button asChild>
              <a href={loaded.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden /> {t("Open in a new tab")}
              </a>
            </Button>
          </div>
        ) : (
          <iframe src={loaded.url} title={file.fileName} referrerPolicy="no-referrer" className="size-full" />
        )
      ) : (
        <div className="h-full overflow-y-auto" tabIndex={0}>
          <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8 sm:py-10">
            <Text text={loaded.text} markdown={file.mimeType === "text/markdown"} />
          </div>
        </div>
      )}
    </FullScreen>
  );
}

function Text({ text, markdown }: { text: string; markdown: boolean }) {
  const t = useT();
  const [shown, setShown] = useState(CHARACTERS);
  if (!text.trim()) return <p className="text-sm text-muted-foreground">{t("This file is empty.")}</p>;
  // Built from React elements: no HTML in the file is ever used.
  if (markdown && text.length <= CHARACTERS) return <Markdown source={text} />;
  return (
    <>
      <pre className="whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed">{text.slice(0, shown)}</pre>
      {shown < text.length ? (
        <Button variant="outline" size="sm" className="mt-4" onClick={() => setShown(shown + CHARACTERS)}>
          {t("Show more")}
        </Button>
      ) : null}
    </>
  );
}
