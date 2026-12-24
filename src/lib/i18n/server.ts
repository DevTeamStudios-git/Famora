import "server-only";
import { cookies, headers } from "next/headers";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  normalizeLocale,
  type Locale,
} from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import type { Messages, Translator } from "@/lib/i18n/types";
import en from "@/lib/i18n/messages/en.json";
import fr from "@/lib/i18n/messages/fr.json";
import es from "@/lib/i18n/messages/es.json";
import de from "@/lib/i18n/messages/de.json";
import pt from "@/lib/i18n/messages/pt.json";
import it from "@/lib/i18n/messages/it.json";

const messagesByLocale: Record<Locale, Messages> = {
  en,
  fr,
  es,
  de,
  pt,
  it,
};

/** Header the Android app sends with its chosen language (it has no cookies). */
export const LOCALE_HEADER = "x-famora-locale";

export async function getLocale(): Promise<Locale> {
  try {
    const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (fromCookie) return normalizeLocale(fromCookie);
    return normalizeLocale((await headers()).get(LOCALE_HEADER) ?? DEFAULT_LOCALE);
  } catch {
    // Outside a request (scripts, unit tests): use the default language.
    return DEFAULT_LOCALE;
  }
}

export function getMessages(locale: Locale): Messages {
  return messagesByLocale[locale];
}

/** Translator for someone else's language, like the reader of a notification. */
export const translatorFor = (locale: Locale): Translator =>
  createTranslator(messagesByLocale[locale], messagesByLocale.en);

/** Translator for Server Components and Server Actions. */
export async function getT(): Promise<Translator> {
  const locale = await getLocale();
  return createTranslator(messagesByLocale[locale], messagesByLocale.en);
}

export async function getI18n(): Promise<{
  locale: Locale;
  messages: Messages;
  t: Translator;
}> {
  const locale = await getLocale();
  const messages = messagesByLocale[locale];
  return {
    locale,
    messages,
    t: createTranslator(messages, messagesByLocale.en),
  };
}
