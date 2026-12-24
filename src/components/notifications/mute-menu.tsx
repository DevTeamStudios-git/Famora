"use client";

import * as React from "react";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MUTE_CHOICES, MUTE_LABELS, type MuteChoice } from "@/lib/notifications/settings";
import { useLocale, useT } from "@/lib/i18n/client";
import { setConversationMute } from "@/server/actions/notifications";

/** `initial` is null when the conversation is not muted. */
export function MuteMenu({ conversationId, initial }: { conversationId: string; initial: { until: string | null } | null }) {
  const t = useT();
  const locale = useLocale();
  const [mute, setMute] = React.useState(initial);
  const [pending, start] = React.useTransition();
  const choose = (choice: MuteChoice | null) =>
    start(async () => {
      try {
        const result = await setConversationMute(conversationId, choice);
        if (!result.ok) return void toast.error(t(result.error));
        setMute(result.data.muted ? { until: result.data.until } : null);
        toast.success(result.data.muted ? t("Conversation muted") : t("Notifications are back on"));
      } catch {
        toast.error(t("Could not save. Please try again."));
      }
    });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          disabled={pending}
          aria-label={mute ? t("Conversation muted. Change notifications") : t("Mute conversation")}
        >
          {mute ? <BellOff className="size-4" /> : <Bell className="size-4" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {mute ? (
          <>
            <DropdownMenuLabel className="font-normal text-muted-foreground">
              {mute.until
                ? t("Muted until {time}", { time: new Date(mute.until).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) })
                : t("Muted until you turn it back on")}
            </DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => choose(null)}>
              <Bell className="size-4" aria-hidden /> {t("Unmute")}
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuLabel>{t("Mute conversation")}</DropdownMenuLabel>
            {MUTE_CHOICES.map((choice) => (
              <DropdownMenuItem key={choice} onSelect={() => choose(choice)}>
                {t(MUTE_LABELS[choice])}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
