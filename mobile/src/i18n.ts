// App translations. Strings are English keys, translated from
// messages.generated.ts (built from the web's src/lib/i18n/messages by
// `node scripts/i18n-mobile.mjs`). The language follows the signed-in
// account; before sign-in it follows the phone's language.
import { useSyncExternalStore } from 'react';
import {
  MESSAGES,
  LOCALES,
  LOCALE_LABELS,
  type AppLocale,
} from './messages.generated';

export { LOCALES, LOCALE_LABELS, type AppLocale };

function isLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

function deviceLocale(): AppLocale {
  try {
    const tag = Intl.DateTimeFormat().resolvedOptions().locale.slice(0, 2);
    return isLocale(tag) ? tag : 'en';
  } catch {
    return 'en';
  }
}

let current: AppLocale = deviceLocale();
const listeners = new Set<() => void>();

export function getLocale(): AppLocale {
  return current;
}

/** Switch the app language; screens re-render through useLocale(). */
export function setLocale(value: unknown) {
  const next = isLocale(value) ? value : deviceLocale();
  if (next === current) return;
  current = next;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Subscribe a component (the app root) to language changes. */
export function useLocale(): AppLocale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

export type TranslateVars = Record<string, string | number>;

/** Translate an English string, filling `{name}` placeholders. */
export function t(key: string, vars?: TranslateVars): string {
  const template = MESSAGES[current]?.[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}
