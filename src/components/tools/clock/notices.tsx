"use client";

import * as React from "react";
import { BellRing, Info } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/tools/ui";

type Permission = NotificationPermission | "unsupported";
const read = (): Permission => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);
const listeners = new Set<() => void>();
const watch = (listener: () => void) => {
  listeners.add(listener);
  // Changed in the browser's own settings meanwhile.
  document.addEventListener("visibilitychange", listener);
  return () => { listeners.delete(listener); document.removeEventListener("visibilitychange", listener); };
};
export function useNoticePermission() {
  const permission = React.useSyncExternalStore(watch, read, () => "default" as const);
  const ask = async () => {
    await Notification.requestPermission().catch(() => {});
    for (const listener of listeners) listener();
  };
  return { permission, ask };
}

/** Says plainly what a browser can and cannot do. */
export function ReachNote() {
  const t = useT();
  const { permission, ask } = useNoticePermission();
  return (
    <div className="t-note c-reach">
      <Info size={18} aria-hidden />
      <div>
        <p>{t("A browser can only ring while Famora's tools are open here and this device is awake. Close the page and it stays silent.")}</p>
        <p className="t-muted">{t("For alarms you rely on, use the Famora app on your phone. It rings when the phone is locked, too.")}</p>
        {permission === "default" && <Button onClick={() => void ask()}><BellRing size={18} aria-hidden />{t("Allow notifications")}</Button>}
        {permission === "denied" && <p>{t("Notifications are blocked for this site. You can allow them in your browser's site settings.")}</p>}
      </div>
    </div>
  );
}
