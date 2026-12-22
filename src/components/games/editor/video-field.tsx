"use client";

import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Link2, Trash2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/games/editor/fields";
import { VideoPlayer } from "@/components/games/live/slides/video-player";
import { parseVideoUrl, watchUrl, type VideoSource } from "@/lib/games/builder/slides";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { confirmQuizVideo, createVideoUpload } from "@/server/actions/games";
import { useT } from "@/lib/i18n/client";

const LOCAL_CLOCK = { now: () => Date.now() };

/** Reads a video file's length in the browser; null when it can't be played here. */
function videoSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const element = document.createElement("video");
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    element.preload = "metadata";
    element.onloadedmetadata = () => done(Number.isFinite(element.duration) && element.duration > 0 ? Math.round(element.duration * 10) / 10 : null);
    element.onerror = () => done(null);
    element.src = url;
  });
}

/** A YouTube or Vimeo link, or a video uploaded to the family's private storage. */
export function VideoField({
  source,
  videoUrl,
  onChange,
}: {
  source: VideoSource | null;
  videoUrl: string | null;
  onChange: (value: { source: VideoSource | null; url: string | null; seconds: number | null }) => void;
}) {
  const t = useT();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState("");
  const [uploading, setUploading] = useState(false);

  const applyLink = () => {
    const parsed = parseVideoUrl(link);
    if (!parsed) return setProblem(t("That isn't a YouTube or Vimeo video link."));
    setProblem("");
    setLink("");
    onChange({ source: parsed, url: null, seconds: null });
  };
  const upload = async (file: File) => {
    setProblem("");
    setUploading(true);
    try {
      const ticket = await createVideoUpload({ contentType: file.type, size: file.size });
      if (!ticket.ok) return setProblem(t(ticket.error));
      const { path, token } = ticket.data;
      const sent = await getSupabaseBrowserClient().storage.from("families").uploadToSignedUrl(path, token, file, { contentType: file.type });
      if (sent.error) return setProblem(t("The video could not be uploaded. Please try again."));
      const checked = await confirmQuizVideo({ path });
      if (!checked.ok) return setProblem(t(checked.error));
      onChange({ source: { kind: "upload", path }, url: checked.data.url, seconds: await videoSeconds(file) });
    } catch {
      toast.error(t("The video could not be uploaded. Please try again."));
    } finally {
      setUploading(false);
    }
  };

  if (source)
    return (
      <div className="space-y-3">
        <VideoPlayer key={JSON.stringify(source)} source={source} uploadUrl={videoUrl ?? ""} title="" video={undefined} clock={LOCAL_CLOCK} role="host" follow={false} controls />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ source: null, url: null, seconds: null })}>
            <Trash2 aria-hidden /> {t("Remove")}
          </Button>
          <span className="truncate text-[12.5px] text-muted-foreground">{watchUrl(source) ?? t("Uploaded video, private to your family")}</span>
        </div>
      </div>
    );
  return (
    <div className="space-y-3 rounded-2xl border border-dashed border-input p-4">
      <div className="space-y-2">
        <FieldLabel htmlFor={id} hint={t("YouTube or Vimeo")}>
          {t("Video link")}
        </FieldLabel>
        <div className="flex gap-2">
          <Input
            id={id}
            type="url"
            inputMode="url"
            value={link}
            placeholder="https://www.youtube.com/watch?v=…"
            onChange={(event) => setLink(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
            }}
            aria-invalid={!!problem}
          />
          <Button type="button" variant="outline" onClick={applyLink} disabled={!link.trim()}>
            <Link2 aria-hidden /> {t("Use link")}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          type="file"
          accept="video/mp4,video/webm"
          className="sr-only"
          aria-label={t("Upload a video")}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
            event.target.value = "";
          }}
        />
        <Button type="button" variant="outline" loading={uploading} onClick={() => input.current?.click()}>
          {uploading ? null : <Upload aria-hidden />} {uploading ? t("Uploading…") : t("Upload a video")}
        </Button>
        <span className="text-[12.5px] text-muted-foreground">{t("MP4 or WebM, up to 50 MB")}</span>
      </div>
      {problem ? (
        <p role="alert" className="text-[13px] text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
