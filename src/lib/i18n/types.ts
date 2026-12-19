import type { Locale } from "@/lib/i18n/config";

export type Messages = Record<string, string>;
export type TranslateVars = Record<string, string | number>;
export type Translator = (key: string, vars?: TranslateVars) => string;

export type LocaleMessages = Record<Locale, Messages>;
