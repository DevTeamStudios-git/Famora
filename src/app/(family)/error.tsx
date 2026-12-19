"use client";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { useT } from "@/lib/i18n/client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  const t = useT();
  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-xl border bg-card p-8">
      <h1 className="text-[26px] font-medium leading-tight">{t("Could not load this page")}</h1>
      <p className="text-sm text-muted-foreground">
        {t("The service may be unavailable, or this tool may be disabled for your account. Try again or return to the family home.")}</p>
      <div className="flex gap-3">
        <Button onClick={reset}>{t("Try again")}</Button>
        <Button asChild variant="outline">
          <Link href="/">{t("Home")}</Link>
        </Button>
      </div>
    </div>
  );
}
