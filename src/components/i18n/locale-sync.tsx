"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/client";

/**
 * Keeps the browser locale cookie in sync with the signed-in account's saved
 * language preference (for example after signing in on a new device).
 */
export function LocaleSync({ language }: { language: string | null | undefined }) {
  const router = useRouter();
  const current = useLocale();

  useEffect(() => {
    if (!isLocale(language) || language === current) return;
    document.cookie = `${LOCALE_COOKIE}=${language}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    router.refresh();
  }, [language, current, router]);

  return null;
}
