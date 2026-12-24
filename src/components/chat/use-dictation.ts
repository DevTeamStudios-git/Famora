"use client";

import * as React from "react";

export type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
};

/** How often a recognizer that ended by itself (a long pause) is started again. */
const MAX_RESTARTS = 1;

function recognitionConstructor() {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Speech to text into a text field.
 *
 * The recognizer's callbacks outlive the render that created them, so what they
 * need to know lives in a ref: `current` is the recognizer that may still write
 * or restart. Stop clears it first, which makes every later callback a no-op.
 */
export function useDictation({
  onText,
  onError,
  onEnd,
}: {
  /** The whole field: what was there at the start, plus everything heard. */
  onText: (text: string) => void;
  onError: (code: string) => void;
  /** Dictation is over, however it ended. */
  onEnd?: () => void;
}) {
  const [dictating, setDictating] = React.useState(false);
  const [supported, setSupported] = React.useState(false);
  const current = React.useRef<SpeechRecognitionLike | null>(null);

  React.useEffect(() => {
    queueMicrotask(() => setSupported(recognitionConstructor() !== null));
  }, []);

  /** Closes the microphone at once; what is already written stays. */
  const release = React.useCallback(() => {
    const recognition = current.current;
    if (!recognition) return false;
    current.current = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    recognition.abort();
    return true;
  }, []);

  React.useEffect(() => () => void release(), [release]);

  function stop() {
    if (!release()) return;
    setDictating(false);
    onEnd?.();
  }

  function start(base: string, lang: string) {
    const Recognition = recognitionConstructor();
    if (!Recognition) return;
    release();
    const recognition = new Recognition();
    current.current = recognition;
    let heard = "";
    let restarts = 0;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = lang;
    recognition.onresult = (event) => {
      if (current.current !== recognition) return;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const { transcript } = event.results[i][0];
        if (event.results[i].isFinal) heard += transcript + " ";
        else interim = transcript;
      }
      onText(
        [base.trimEnd(), heard.trim(), interim.trim()].filter(Boolean).join(" "),
      );
    };
    recognition.onerror = (event) => {
      if (current.current !== recognition) return;
      onError(event.error);
      stop();
    };
    recognition.onend = () => {
      if (current.current !== recognition) return;
      if (restarts < MAX_RESTARTS) {
        restarts += 1;
        try {
          recognition.start();
          return;
        } catch {
          // Fall through and finish.
        }
      }
      stop();
    };
    setDictating(true);
    try {
      recognition.start();
    } catch {
      // Already started, or unsupported in this browser or context.
      stop();
    }
  }

  return { dictating, supported, start, stop };
}
