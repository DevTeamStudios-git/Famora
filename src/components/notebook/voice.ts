"use client";

import * as React from "react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n/client";

type Heard = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; onresult: (event: Heard) => void; onerror: (event: { error: string }) => void; onend: () => void; start: () => void; stop: () => void; abort: () => void };
const maker = () => (window as unknown as Record<string, (new () => Recognition) | undefined>).SpeechRecognition ?? (window as unknown as Record<string, (new () => Recognition) | undefined>).webkitSpeechRecognition;

/** `once`: stops by itself after the first words. Speech to text, done by the browser. Some browsers send the sound to their maker for that. */
export function useVoice(onWords: (words: string) => void, once = false) {
  const t = useT();
  const locale = useLocale();
  const possible = React.useSyncExternalStore(() => () => {}, () => Boolean(maker()), () => false);
  const [listening, setListening] = React.useState(false);
  const current = React.useRef<Recognition | null>(null);
  const write = React.useRef(onWords);
  React.useEffect(() => { write.current = onWords; });
  React.useEffect(() => () => current.current?.abort(), []);
  const toggle = () => {
    if (current.current) return current.current.stop();
    const Maker = maker();
    if (!Maker) return;
    const recognition = new Maker();
    recognition.lang = locale;
    recognition.continuous = !once;
    recognition.interimResults = false;
    recognition.onresult = ({ resultIndex, results }) => { for (let at = resultIndex; at < results.length; at++) if (results[at].isFinal) { write.current(results[at][0].transcript.trim()); if (once) recognition.stop(); } };
    recognition.onerror = ({ error }) => { if (error !== "aborted" && error !== "no-speech") toast.error(t(error === "not-allowed" ? "Allow the microphone for Famora in your browser first." : "Dictation did not work. Try again.")); };
    recognition.onend = () => { current.current = null; setListening(false); };
    current.current = recognition;
    try { recognition.start(); setListening(true); toast.info(t("Listening. Your browser may send the sound to its maker to turn it into text.")); }
    catch { current.current = null; }
  };
  return { possible, listening, toggle };
}
