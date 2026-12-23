"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Download, ExternalLink, Loader2, RotateCcw, WrapText } from "lucide-react";
import { toast } from "sonner";

import { VideoPlayer } from "@/components/games/live/slides/video-player";
import { Markdown } from "@/components/shared/markdown";
import { PostPreview } from "@/components/shared/parts";
import { useDownload } from "@/components/shared/use-file-link";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SHARED_FILE_TYPES } from "@/lib/shared/config";
import { buildHtmlPreview } from "@/lib/shared/html-preview";
import { decodeSharedText } from "@/lib/shared/text";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { openSharedFile } from "@/server/actions/shared";
import type { SharedDetail } from "@/server/queries/shared";

const CLOCK = { now: () => Date.now() };
const frame = "overflow-hidden rounded-2xl border bg-card";
/** Shown at first, and added by each "Show more". Keeps big files smooth. */
const LINES = 1000;
const CHARACTERS = 100_000;

export function SharedViewer({ post }: { post: SharedDetail }) {
  const t = useT();
  const download = useDownload();

  if (post.link && post.preview.youtubeId)
    return (
      <VideoPlayer
        source={{ kind: "youtube", videoId: post.preview.youtubeId }}
        uploadUrl={null}
        title={post.title}
        video={undefined}
        clock={CLOCK}
        role="viewer"
        follow={false}
        controls
      />
    );
  if (post.link)
    return (
      <div className={frame}>
        <PostPreview post={post} large />
        <div className="flex flex-col gap-3 border-t p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-medium">
              {post.link.domain}
              {post.link.secure ? null : (
                <span className="rounded-md bg-warning/12 px-1.5 py-0.5 text-xs text-warning">{t("Not secure")}</span>
              )}
            </p>
            <p className="truncate text-xs text-muted-foreground">{post.link.url}</p>
          </div>
          <Button asChild>
            <a href={post.link.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden /> {t("Open {domain}", { domain: post.link.domain })}
            </a>
          </Button>
        </div>
      </div>
    );

  const type = post.file ? SHARED_FILE_TYPES[post.file.ext] : undefined;
  if (type?.text) return <TextFile key={post.file!.name + post.file!.size} post={post} />;
  if (post.file?.ext === "pdf") return <Pdf post={post} />;
  return (
    <div className={frame}>
      <PostPreview post={post} large />
      <div className="flex flex-col items-center gap-3 border-t p-4 text-center text-sm text-muted-foreground">
        {post.can.download
          ? t("This kind of file opens in an app on your device.")
          : t("The author turned off downloads for this file.")}
        {post.can.download ? (
          <Button onClick={() => void download(post.id)}>
            <Download aria-hidden /> {t("Download")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

type Loaded<T> = { state: "loading" } | { state: "failed"; error: string } | { state: "ready"; value: T };

/** Asks for a fresh address each time: they only last minutes. */
function useSharedFile<T>(id: string, read: (url: string) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });
  useEffect(() => {
    let live = true;
    const settle = (value: Loaded<T>) => {
      if (live) setLoaded(value);
    };
    openSharedFile({ id })
      .then(async (result) =>
        settle(result.ok ? { state: "ready", value: await read(result.data.url) } : { state: "failed", error: result.error }),
      )
      .catch(() => settle({ state: "failed", error: "The file could not be opened. Please try again." }));
    return () => {
      live = false;
    };
  }, [id, attempt, read]);
  const retry = useCallback(() => {
    setLoaded({ state: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { loaded, retry };
}

function Pending({ loaded, retry }: { loaded: Exclude<Loaded<unknown>, { state: "ready" }>; retry: () => void }) {
  const t = useT();
  return (
    <div className={cn(frame, "flex aspect-video flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground")}>
      {loaded.state === "loading" ? (
        <p role="status" className="flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {t("Loading…")}
        </p>
      ) : (
        <>
          <p role="alert">{t(loaded.error)}</p>
          <Button variant="outline" onClick={retry}>
            <RotateCcw aria-hidden /> {t("Try again")}
          </Button>
        </>
      )}
    </div>
  );
}

const keepUrl = async (url: string) => url;

/** The browser's own PDF viewer, showing the file from storage. */
function Pdf({ post }: { post: SharedDetail }) {
  const t = useT();
  const { loaded, retry } = useSharedFile(post.id, keepUrl);
  if (loaded.state !== "ready") return <Pending loaded={loaded} retry={retry} />;
  return (
    <div className="space-y-2">
      {navigator.pdfViewerEnabled === false ? (
        <div className={frame}>
          <PostPreview post={post} large />
        </div>
      ) : (
        <iframe src={loaded.value} title={post.title} referrerPolicy="no-referrer" className={cn(frame, "h-[75dvh] w-full")} />
      )}
      <Button variant="outline" size="sm" asChild>
        <a href={loaded.value} target="_blank" rel="noopener noreferrer">
          <ExternalLink aria-hidden /> {t("Open in a new tab")}
        </a>
      </Button>
    </div>
  );
}

async function readTextFrom(url: string): Promise<string> {
  const response = await fetch(url, { referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`Status ${response.status}`);
  return decodeSharedText(new Uint8Array(await response.arrayBuffer()));
}

function TextFile({ post }: { post: SharedDetail }) {
  const t = useT();
  const { loaded, retry } = useSharedFile(post.id, readTextFrom);
  if (loaded.state !== "ready") return <Pending loaded={loaded} retry={retry} />;
  const text = loaded.value;
  const ext = post.file!.ext;
  if (ext === "txt") return <PlainText text={text} />;
  if (ext === "md")
    return text.length > CHARACTERS ? (
      <PlainText text={text} />
    ) : (
      <div className={cn(frame, "p-5 sm:p-8")}>
        <Markdown source={text} />
      </div>
    );
  if (ext !== "html") return <Source text={text} />;
  return (
    <Tabs defaultValue="source">
      <TabsList>
        <TabsTrigger value="source">{t("Source")}</TabsTrigger>
        <TabsTrigger value="rendered">{t("Rendered preview")}</TabsTrigger>
      </TabsList>
      <TabsContent value="source">
        <Source text={text} />
      </TabsContent>
      <TabsContent value="rendered">
        <RenderedHtml source={text} title={post.title} />
      </TabsContent>
    </Tabs>
  );
}

/** An uploaded page is never trusted: see buildHtmlPreview for the layers. */
export function RenderedHtml({ source, title }: { source: string; title: string }) {
  const t = useT();
  const page = useMemo(() => buildHtmlPreview(source), [source]);
  return (
    <div className="space-y-2">
      <iframe
        sandbox=""
        srcDoc={page}
        title={t("Rendered preview of {title}", { title })}
        referrerPolicy="no-referrer"
        className={cn(frame, "h-[70dvh] w-full bg-white")}
      />
      <p className="text-xs text-muted-foreground">
        {t("For safety, scripts, links and anything from other sites are turned off here.")}
      </p>
    </div>
  );
}

function PlainText({ text }: { text: string }) {
  const [shown, setShown] = useState(CHARACTERS);
  return (
    <div className={cn(frame, "p-5 sm:p-8")}>
      <pre className="whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed">{text.slice(0, shown)}</pre>
      {shown < text.length ? <More onClick={() => setShown(shown + CHARACTERS)} /> : null}
    </div>
  );
}

export function Source({ text }: { text: string }) {
  const t = useT();
  const [wrap, setWrap] = useState(false);
  const [parts, setParts] = useState(1);
  // Limited by length as well as lines: a minified file is one endless line.
  const { lines, more } = useMemo(() => {
    const whole = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const all = whole.slice(0, parts * CHARACTERS).split("\n");
    const lines = all.slice(0, parts * LINES);
    return { lines, more: whole.length > parts * CHARACTERS || all.length > lines.length };
  }, [text, parts]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("Copied."));
    } catch {
      toast.error(t("Could not copy. Please try again."));
    }
  };
  return (
    <div className={frame}>
      <div className="flex items-center justify-end gap-1 border-b px-2 py-1.5">
        <Button size="sm" variant="ghost" aria-pressed={wrap} className={wrap ? "bg-muted" : undefined} onClick={() => setWrap(!wrap)}>
          <WrapText aria-hidden /> {t("Wrap lines")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void copy()}>
          <Copy aria-hidden /> {t("Copy")}
        </Button>
      </div>
      <div className="max-h-[70dvh] overflow-auto py-3" tabIndex={0} role="region" aria-label={t("Source")}>
        <table className={cn("border-collapse font-mono text-[13px] leading-[1.6]", wrap && "w-full table-fixed")}>
          <colgroup>
            <col className="w-14" />
            <col />
          </colgroup>
          <tbody>
            {lines.map((line, i) => (
              <tr key={i}>
                {/* Drawn by CSS, so selecting the code leaves the numbers out. */}
                <td data-line={i + 1} className="select-none pl-4 pr-3 text-right align-top text-muted-foreground before:content-[attr(data-line)]" />
                <td className={cn("pr-4", wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre")}>{line || " "}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {more ? <More onClick={() => setParts(parts + 1)} /> : null}
      </div>
    </div>
  );
}

function More({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <div className="p-4 text-center">
      <Button variant="outline" size="sm" onClick={onClick}>
        {t("Show more")}
      </Button>
    </div>
  );
}
