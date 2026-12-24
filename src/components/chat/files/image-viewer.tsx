"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullScreen } from "@/components/chat/files/full-screen";
import { TroubleNote } from "@/components/chat/files/parts";
import { useChatFile, useTrouble } from "@/components/chat/files/use-chat-file";
import { useT } from "@/lib/i18n/client";
import type { ChatAttachment } from "@/server/queries/chat";

const MAX_ZOOM = 5;
const SWIPE = 60;

/** Pictures of one message: swipe or use the arrow keys, pinch or double-click to zoom. */
export function ImageViewer({ images, start, onClose }: { images: ChatAttachment[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const image = images[index];
  const go = (step: number) => setIndex((now) => Math.min(images.length - 1, Math.max(0, now + step)));
  // A new picture starts unzoomed, with its own address.
  return <Picture key={image.id} image={image} index={index} count={images.length} go={go} onClose={onClose} />;
}

type View = { zoom: number; x: number; y: number };
const WHOLE: View = { zoom: 1, x: 0, y: 0 };

function Picture({
  image,
  index,
  count,
  go,
  onClose,
}: {
  image: ChatAttachment;
  index: number;
  count: number;
  go: (step: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { url, refresh, download } = useChatFile(image);
  const { trouble, onError, onReady, retry } = useTrouble(refresh);
  const [view, setView] = useState(WHOLE);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const swiped = useRef(0);

  const move = (next: View) => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, next.zoom));
    // Never drag the picture out of sight.
    const room = { x: ((stage.current?.clientWidth ?? 0) * (zoom - 1)) / 2, y: ((stage.current?.clientHeight ?? 0) * (zoom - 1)) / 2 };
    const within = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
    setView({ zoom, x: within(next.x, room.x), y: within(next.y, room.y) });
  };
  const zoomBy = (factor: number) => move({ zoom: view.zoom * factor, x: view.x * factor, y: view.y * factor });

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onPointerMove = (event: React.PointerEvent) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const apart = spread();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size > 1) return void (apart && zoomBy(spread() / apart));
    if (view.zoom > 1) move({ ...view, x: view.x + event.clientX - before.x, y: view.y + event.clientY - before.y });
    else swiped.current += event.clientX - before.x;
  };
  const onPointerEnd = (event: React.PointerEvent) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size) return;
    const distance = swiped.current;
    swiped.current = 0;
    if (view.zoom === 1 && Math.abs(distance) > SWIPE) go(distance < 0 ? 1 : -1);
  };

  return (
    <FullScreen
      title={image.fileName}
      detail={count > 1 ? t("{n} of {count}", { n: index + 1, count }) : undefined}
      onClose={onClose}
      onDownload={() => void download()}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") go(-1);
        else if (event.key === "ArrowRight") go(1);
        else if (event.key === "+" || event.key === "=") zoomBy(1.5);
        else if (event.key === "-") zoomBy(1 / 1.5);
      }}
      actions={
        <>
          <Button type="button" variant="ghost" size="icon" disabled={view.zoom <= 1} onClick={() => zoomBy(1 / 1.5)} aria-label={t("Zoom out")}>
            <ZoomOut aria-hidden />
          </Button>
          <Button type="button" variant="ghost" size="icon" disabled={view.zoom >= MAX_ZOOM} onClick={() => zoomBy(1.5)} aria-label={t("Zoom in")}>
            <ZoomIn aria-hidden />
          </Button>
        </>
      }
    >
      {trouble ? (
        <TroubleNote trouble={trouble} onRetry={() => void retry()} onDownload={() => void download()} className="mx-auto max-w-sm p-8" />
      ) : (
        <div
          ref={stage}
          className="absolute inset-0 touch-none select-none overflow-hidden"
          style={{ cursor: view.zoom > 1 ? "grab" : undefined }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          }}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onDoubleClick={() => (view.zoom > 1 ? setView(WHOLE) : zoomBy(2.5))}
          onWheel={(event) => zoomBy(Math.exp(-event.deltaY / 400))}
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed, expiring address
            <img
              src={url}
              alt={image.caption ?? image.fileName}
              draggable={false}
              onError={onError}
              onLoad={onReady}
              className="size-full object-contain"
              style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
            />
          ) : null}
        </div>
      )}
      {image.caption ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-background/90 px-4 py-3 text-center text-sm">{image.caption}</p>
      ) : null}
      {count > 1 ? (
        <>
          <Button type="button" variant="outline" size="icon" disabled={index === 0} onClick={() => go(-1)} aria-label={t("Previous picture")} className="absolute left-3 top-1/2 -translate-y-1/2 max-sm:hidden">
            <ChevronLeft aria-hidden />
          </Button>
          <Button type="button" variant="outline" size="icon" disabled={index === count - 1} onClick={() => go(1)} aria-label={t("Next picture")} className="absolute right-3 top-1/2 -translate-y-1/2 max-sm:hidden">
            <ChevronRight aria-hidden />
          </Button>
        </>
      ) : null}
    </FullScreen>
  );
}
