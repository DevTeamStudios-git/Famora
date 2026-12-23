import type { Translator } from "@/lib/i18n/types";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Runs a server action. Its error comes back in the reader's language, and a
 * lost connection becomes an ordinary error.
 */
export async function attempt<T>(
  t: Translator,
  action: () => Promise<Result<T>>,
): Promise<Result<T>> {
  try {
    const result = await action();
    return result.ok ? result : { ok: false, error: t(result.error) };
  } catch {
    return {
      ok: false,
      error: t("Something went wrong. Check your connection and try again."),
    };
  }
}
