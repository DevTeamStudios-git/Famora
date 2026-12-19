"use client";

import { useState } from "react";
import { ExternalLink, LockKeyhole, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

const TEMPO_URL = process.env.NEXT_PUBLIC_TEMPO_URL ?? "https://agenda-kappa.vercel.app";

export function TempoAgendaEmbed() {
  const t = useT();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  return <section className="flex min-h-0 flex-1 flex-col gap-4" aria-label={t("Personal Tempo Agenda")}>
    <div className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card p-4">
      <div className="min-w-0 flex-1"><h1 className="flex items-center gap-2 font-semibold"><LockKeyhole className="size-4 text-primary" />{t("Your personal agenda")}</h1><p className="mt-1 text-sm text-muted-foreground">{t("Your original Tempo calendars stay in your Tempo account. Use Share in Tempo to invite people with viewing or editing access.")}</p></div>
      <Button variant="ghost" size="sm" onClick={() => { setLoading(true); setRevision((value) => value + 1); }}><RefreshCw className="mr-2 size-4" />{t("Reload")}</Button>
      <a href={TEMPO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"><ExternalLink className="size-4" />{t("Open Tempo")}</a>
    </div>
    <p className="text-xs text-muted-foreground">{t("Sign in with your existing Tempo account. If your browser prevents sign-in inside this page, use Open Tempo and return here afterward.")}</p>
    <div className="relative min-h-[640px] flex-1 overflow-hidden rounded-2xl border bg-card">
      {loading && <div role="status" className="absolute inset-x-0 top-0 z-10 border-b bg-card px-4 py-3 text-sm text-muted-foreground">{t("Opening Tempo…")}</div>}
      <iframe key={revision} src={TEMPO_URL} title={t("Personal Tempo Agenda")} className="h-[80vh] min-h-[640px] w-full border-0" allow="clipboard-write" onLoad={() => setLoading(false)} />
    </div>
  </section>;
}
