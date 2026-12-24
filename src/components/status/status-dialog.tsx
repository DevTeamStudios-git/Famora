"use client";

import * as React from "react";
import { SmilePlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EmojiPicker } from "@/components/chat/emoji-picker";
import { StatusDot } from "@/components/status/status-dot";
import { useStatuses } from "@/components/status/status-provider";
import {
  CLEAR_LABELS,
  MODE_HINTS,
  STATUS_LABELS,
  STATUS_MESSAGE_LIMIT,
  STATUS_MODES,
  statusLine,
  type ClearChoice,
  type MyStatus,
  type StatusChoice,
} from "@/lib/status/status";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { setMyStatus } from "@/server/actions/status";

function untilLabel(iso: string) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

/** My own status in one line, as the avatar menu and profile show it. */
export function MyStatusLine() {
  const t = useT();
  const me = useStatuses().statuses?.me;
  if (!me) return null;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <StatusDot state={me.state} label={false} />
      <span className="truncate">{statusLine(t(STATUS_LABELS[me.state]), me)}</span>
    </span>
  );
}

export function StatusDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const me = useStatuses().statuses?.me;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
        onOpenAutoFocus={(event) => {
          // Start on the current choice, not on the first one.
          const current = (event.currentTarget as HTMLElement).querySelector<HTMLInputElement>("input:checked");
          if (!current) return;
          event.preventDefault();
          current.focus();
        }}
      >
        {me ? <StatusForm me={me} close={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function StatusForm({ me: current, close }: { me: MyStatus; close: () => void }) {
  const t = useT();
  const { update } = useStatuses();
  // What was set when the dialog opened: a beat must not change the form.
  const [me] = React.useState(current);
  const [mode, setMode] = React.useState(me.mode);
  const [emoji, setEmoji] = React.useState(me.emoji);
  const [message, setMessage] = React.useState(me.message ?? "");
  const [clear, setClear] = React.useState<ClearChoice>(me.clearsAt ? "keep" : "never");
  const [pending, start] = React.useTransition();
  const plain = mode === "AUTOMATIC" && !emoji && !message.trim();
  const isSet = me.mode !== "AUTOMATIC" || Boolean(me.emoji || me.message);

  const save = (choice: StatusChoice) =>
    start(async () => {
      try {
        const result = await setMyStatus({ ...choice, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        if (!result.ok) return void toast.error(t(result.error));
        update(result.data);
        close();
      } catch {
        toast.error(t("Could not save your status. Please try again."));
      }
    });

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save({ mode, emoji, message, clear: plain ? "never" : clear });
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("Your status")}</DialogTitle>
        <DialogDescription>
          {current.shared
            ? t("Your family sees it next to your name.")
            : current.hiddenAdmins
              ? t("Other members always see you as offline. Only Hidden Admins can see this status.")
              : t("Other members always see you as offline. Only you can see this status.")}
        </DialogDescription>
      </DialogHeader>
      <fieldset>
        <legend className="sr-only">{t("Availability")}</legend>
        {STATUS_MODES.map((option) => (
          <label
            key={option}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              mode === option && "bg-accent",
            )}
          >
            <StatusDot state={option === "AUTOMATIC" ? "ONLINE" : option} label={false} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{t(STATUS_LABELS[option])}</span>
              <span className="block text-xs text-muted-foreground">{t(MODE_HINTS[option])}</span>
            </span>
            <input
              type="radio"
              name="status-mode"
              value={option}
              checked={mode === option}
              onChange={() => setMode(option)}
              className="size-4 accent-primary focus-visible:outline-none"
            />
          </label>
        ))}
      </fieldset>
      <div className="space-y-1.5">
        <label htmlFor="status-message" className="text-sm font-medium">
          {t("Message")} <span className="font-normal text-muted-foreground">{t("(optional)")}</span>
        </label>
        <div className="flex items-center gap-2">
          <EmojiPicker
            align="start"
            onSelect={setEmoji}
            trigger={
              <Button type="button" variant="outline" size="icon" aria-label={emoji ? t("Change emoji {emoji}", { emoji }) : t("Add an emoji")}>
                {emoji ? <span className="text-lg leading-none">{emoji}</span> : <SmilePlus className="size-4" aria-hidden />}
              </Button>
            }
          />
          <Input
            id="status-message"
            value={message}
            maxLength={STATUS_MESSAGE_LIMIT}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={t("e.g. Studying until dinner")}
            aria-describedby="status-count"
            autoComplete="off"
          />
          {emoji || message ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("Remove the message")}
              onClick={() => {
                setEmoji(null);
                setMessage("");
              }}
            >
              <X className="size-4" aria-hidden />
            </Button>
          ) : null}
        </div>
        <p id="status-count" className="text-right text-xs tabular-nums text-muted-foreground">
          {message.length}/{STATUS_MESSAGE_LIMIT}
        </p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="status-clear" className="text-sm font-medium">
          {t("Clear it")}
        </label>
        <select
          id="status-clear"
          className="h-10 w-full rounded-md border bg-background px-3 text-sm disabled:opacity-50"
          value={plain ? "never" : clear}
          disabled={plain}
          onChange={(event) => setClear(event.target.value as ClearChoice)}
        >
          {me.clearsAt ? <option value="keep">{t("At {time}", { time: untilLabel(me.clearsAt) })}</option> : null}
          {Object.entries(CLEAR_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {t(label)}
            </option>
          ))}
        </select>
      </div>
      <DialogFooter>
        {isSet ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => save({ mode: "AUTOMATIC", emoji: null, message: null, clear: "never" })}
          >
            {t("Clear status")}
          </Button>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? t("Saving…") : t("Save status")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** My status with a button to change it, for the profile page. */
export function MyStatusCard() {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  if (!useStatuses().statuses) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
      <MyStatusLine />
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("Change status")}
      </Button>
      <StatusDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
