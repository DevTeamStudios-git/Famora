"use client";

import { AudioPlayer } from "@/components/chat/files/audio-player";
import { useChatFile } from "@/components/chat/files/use-chat-file";
import { useT } from "@/lib/i18n/client";
import type { ChatAttachment } from "@/server/queries/chat";

export function VoiceMessagePlayer({ file, durationMs }: { file: ChatAttachment; durationMs: number | null }) {
  const t = useT();
  const { url, refresh, download } = useChatFile(file);
  return (
    <AudioPlayer
      url={url}
      label={t("Voice message")}
      durationMs={durationMs}
      refresh={refresh}
      onDownload={() => void download()}
      className="mt-1 max-w-xs"
    />
  );
}
