"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Check, CloudOff, CloudUpload, LogIn, RefreshCw, Settings2, TriangleAlert } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { LOOKS, accentOf } from "@/lib/tools/settings";
import { TOOL_SETTINGS_PATH } from "@/lib/tools/catalog";
import { useLook, useSuiteSettings, useSyncStatus, useToolStore } from "@/components/tools/provider";
import { Button, SuiteRoot } from "@/components/tools/ui";
import { keepPageOffline } from "@/components/tools/offline";
import "./suite.css";

const DENSITY = { compact: 0.7, comfortable: 1, spacious: 1.35 };

/** The member's theme as attributes for an element with the class "suite". */
export function useSuiteLook() {
  const { values } = useSuiteSettings();
  const { look, background } = useLook();
  const colors = LOOKS[look];
  const accent = accentOf(values.accent, look);
  // High contrast means just that: nothing behind the words.
  const back = look === "contrast" || (values.background === "image" && !background) ? "solid" : values.background;
  const glass = values.glass && look !== "contrast" && back !== "solid";
  const style = {
    "--t-bg": colors.bg, "--t-surface": colors.surface, "--t-ink": colors.ink, "--t-muted": colors.muted,
    "--t-line": colors.line, "--t-danger": colors.danger,
    "--t-panel": glass ? `color-mix(in srgb, ${colors.surface} 88%, transparent)` : colors.surface,
    "--t-accent": accent.fill, "--t-accent-ink": accent.ink, "--t-accent-text": accent.text, "--t-ring": accent.ringed,
    "--t-round": values.radius / 100, "--t-density": DENSITY[values.density], "--t-text": values.textSize / 100,
    "--t-back-blur": `${values.backgroundBlur}px`, "--t-back-dim": values.backgroundDim / 100,
  } as React.CSSProperties;
  return { style, "data-look": look, "data-font": values.font, "data-motion": values.motion, "data-back": back, "data-glass": glass ? "" : undefined };
}

/** The frame of every tool: the member's theme, a title bar and the page. */
export function ToolSurface({ title, back = "/tools", actions, settingsLink = true, children }: {
  title: string; back?: string; actions?: React.ReactNode; settingsLink?: boolean; children: React.ReactNode;
}) {
  const t = useT();
  const { values } = useSuiteSettings();
  const { background } = useLook();
  const theme = useSuiteLook();
  const [root, setRoot] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => keepPageOffline(), []);

  return (
    <div className="agenda-full-bleed">
      <div ref={setRoot} className="suite" {...theme}>
        <div className="t-back" aria-hidden data-gradient={values.gradient}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture from this device */}
          {theme["data-back"] === "image" && background && <><img src={background} alt="" /><span /></>}
          {theme["data-back"] === "gradient" && <><i /><i /><i /></>}
        </div>
        <SuiteRoot value={root}>
          <div className="t-page">
            <header className="t-top">
              <Link href={back} className="t-btn ghost icon" aria-label={t("Back")} title={t("Back")}><ArrowLeft size={20} /></Link>
              <h1>{title}</h1>
              <SyncStatus />
              {actions}
              {settingsLink && <Link href={TOOL_SETTINGS_PATH} className="t-btn ghost icon" aria-label={t("Tool settings")} title={t("Tool settings")}><Settings2 size={20} /></Link>}
            </header>
            <main className="t-main">{children}</main>
          </div>
        </SuiteRoot>
      </div>
    </div>
  );
}

/** Says where the member's changes are: here only, on their way, or saved. */
export function SyncStatus() {
  const t = useT();
  const store = useToolStore();
  const { sync, pending, message } = useSyncStatus();
  const size = 18;
  const [icon, text] =
    sync === "offline" ? [<CloudOff key="i" size={size} />, pending ? t("Offline. Changes waiting on this device: {count}.", { count: pending }) : t("Offline. Everything here still works.")]
    : sync === "signed-out" ? [<LogIn key="i" size={size} />, t("Sign in again to save to your account.")]
    : sync === "error" ? [<TriangleAlert key="i" size={size} />, message ? t(message) : t("Not saved to your account yet. Tap to try again.")]
    : pending ? [<CloudUpload key="i" size={size} />, t("Saving…")]
    : sync === "syncing" ? [<RefreshCw key="i" size={size} className="t-spin" />, t("Syncing…")]
    : [<Check key="i" size={size} />, t("Up to date")];
  const quiet = sync === "idle" || sync === "syncing";
  if (sync === "signed-out") return <a href="/login" className="t-btn ghost" title={text}>{icon}{t("Sign in")}</a>;
  return (
    <>
      <Button look="ghost" className="icon" aria-label={text} title={text} onClick={() => void store.sync()}>{icon}</Button>
      <span className="sr-only" role="status">{quiet ? "" : text}</span>
    </>
  );
}

export function ToolSkeleton() {
  return (
    <div className="agenda-full-bleed" aria-busy="true">
      <div className="m-4 h-11 w-52 rounded-full bg-muted" />
      <div className="flex-1 rounded-t-3xl border bg-card" />
    </div>
  );
}
