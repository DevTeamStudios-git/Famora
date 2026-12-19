"use client";

import * as React from "react";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import type { Messages, Translator } from "@/lib/i18n/types";

type LocaleContextValue = {
  locale: Locale;
  messages: Messages;
  t: Translator;
};

const defaultContext: LocaleContextValue = {
  locale: DEFAULT_LOCALE,
  messages: {},
  t: createTranslator({}, {}),
};

const LocaleContext = React.createContext<LocaleContextValue>(defaultContext);

export function LocaleProvider({
  locale,
  messages,
  children,
}: {
  locale: Locale;
  messages: Messages;
  children: React.ReactNode;
}) {
  const value = React.useMemo<LocaleContextValue>(
    () => ({
      locale,
      messages,
      t: createTranslator(messages, {}),
    }),
    [locale, messages],
  );
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useLocale(): Locale {
  return React.useContext(LocaleContext).locale;
}

export function useT(): Translator {
  return React.useContext(LocaleContext).t;
}
