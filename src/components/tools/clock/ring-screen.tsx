"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlarmClock, Hourglass, VolumeX } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { mathsProblem, solves } from "@/lib/tools/clock";
import { useSuiteLook } from "@/components/tools/surface";
import { Button } from "@/components/tools/ui";
import { useClockFormat } from "./format";
import type { RingItem } from "./keeper";
import "./clock.css";

/** Covers everything until it is answered. Escape does not close it: that is too easy to hit half asleep. */
export function RingScreen({ item, waiting, silent, onStop, onSnooze }: {
  item: RingItem; waiting: number; silent: boolean; onStop: () => void; onSnooze: () => void;
}) {
  const t = useT();
  const format = useClockFormat();
  const theme = useSuiteLook();
  const alarm = item.kind === "alarm";
  const kind = alarm ? t("Alarm") : t("Time is up");
  const title = alarm ? format.time(item.at) : item.name || t("Timer");
  const keep = (event: Event) => event.preventDefault();
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Content className="suite c-ring" {...theme} aria-describedby={undefined} onEscapeKeyDown={keep} onPointerDownOutside={keep} onInteractOutside={keep}>
          <div className="c-ring-in" role="alert">
            <p className="c-ring-kind">{kind}</p>
            <Dialog.Title className="c-ring-title t-num">{title}</Dialog.Title>
            {alarm && item.name && <p className="c-ring-name">{item.name}</p>}
            {waiting > 0 && <p className="t-muted">{t("{count} more waiting", { count: waiting })}</p>}
          </div>
          <div className="c-pulse" aria-hidden><i /><i /><b>{alarm ? <AlarmClock size={56} /> : <Hourglass size={56} />}</b></div>
          {silent && <p className="t-note" role="status"><VolumeX size={18} />{t("Your browser blocked the sound. Tap anywhere to hear it.")}</p>}
          <div className="c-ring-actions">
            {item.sum && <Sum onSolved={onStop} />}
            {item.snooze > 0 && <Button onClick={onSnooze}>{t("Snooze {minutes} min", { minutes: item.snooze })}</Button>}
            {!item.sum && <Button look="primary" strong onClick={onStop} autoFocus>{t("Stop")}</Button>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Sum({ onSolved }: { onSolved: () => void }) {
  const t = useT();
  const id = React.useId();
  const [problem] = React.useState(() => mathsProblem());
  const [typed, setTyped] = React.useState("");
  const [wrong, setWrong] = React.useState(false);
  const change = (text: string) => {
    setTyped(text);
    setWrong(false);
    if (solves(problem, text)) onSolved();
  };
  return (
    <form className="c-sum" onSubmit={(event) => { event.preventDefault(); if (typed.trim()) { setWrong(true); setTyped(""); } }}>
      <label htmlFor={id} className="t-muted">{t("Solve this to stop the alarm")}</label>
      <div>
        <span className="c-sum-text t-num">{problem.text} =</span>
        <input id={id} className="t-field t-num" inputMode="numeric" autoComplete="off" autoFocus maxLength={6} value={typed} aria-label={`${problem.text} =`} aria-invalid={wrong} onChange={(event) => change(event.target.value)} />
        <Button type="submit" look="primary">{t("Check")}</Button>
      </div>
      <p role="alert" className="c-wrong">{wrong && t("Not quite. Try again.")}</p>
    </form>
  );
}
