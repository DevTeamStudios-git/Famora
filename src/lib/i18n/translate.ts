import type {
  Messages,
  TranslateVars,
  Translator,
} from "@/lib/i18n/types";

/**
 * Translate `key` using the current locale's message map, falling back to the
 * English message map and finally to the key itself. Supports `{name}`
 * interpolation so dynamic copy can stay readable in every language.
 */
export function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name)
      ? String(vars[name])
      : match,
  );
}

export function translateWith(
  messages: Messages,
  fallback: Messages,
  key: string,
  vars?: TranslateVars,
): string {
  const template = messages[key] ?? fallback[key] ?? key;
  return interpolate(template, vars);
}

export function createTranslator(
  messages: Messages,
  fallback: Messages,
): Translator {
  return (key, vars) => translateWith(messages, fallback, key, vars);
}
