"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useT } from "@/lib/i18n/client";
import { setLocale } from "@/server/actions/locale";
import { LanguageCards } from "@/components/i18n/language-switcher";

export function AppLanguagePicker() {
  const locale = useLocale();
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function change(next: string) {
    startTransition(async () => {
      const result = await setLocale(next);
      if (result.ok) router.refresh();
    });
  }

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-[15px] font-medium">{t("App language")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Choose the language used across Famora.")}
        </p>
      </div>
      <LanguageCards
        value={locale}
        onSelect={change}
        pending={pending}
      />
      {pending ? (
        <p className="text-xs text-muted-foreground" role="status">
          {t("Updating language…")}
        </p>
      ) : null}
    </section>
  );
}
