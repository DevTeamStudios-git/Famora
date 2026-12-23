"use client";

import { useOnline } from "@/components/shared/parts";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

export default function SharedErrorPage({ retry }: { retry: () => void }) {
  const t = useT();
  const online = useOnline();
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-3xl border border-dashed px-6 py-16 text-center">
      <h1 className="text-lg font-medium">{online ? t("Could not load this page") : t("You're offline")}</h1>
      <p className="text-sm text-muted-foreground">
        {online ? t("Please try again in a moment.") : t("Check your connection, then try again.")}
      </p>
      <Button onClick={() => retry()}>{t("Try again")}</Button>
    </div>
  );
}
