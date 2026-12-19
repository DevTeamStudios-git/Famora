"use client";

import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/i18n/client";

export default function AccessDeniedPage() {
  const t = useT();
  const router = useRouter();

  async function signOut() {
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader className="items-center text-center">
        <CardTitle className="text-xl">{t("You don't have access to this family")}</CardTitle>
        <CardDescription>
          {t("This Famora family is private and only approved Google accounts can access it.")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-center text-xs text-muted-foreground">
          {t("If you believe this is a mistake, ask your Family Chief to add your Google account, then sign out and try again.")}</p>
        <Button variant="outline" className="w-full" onClick={signOut}>
          {t("Sign out and use a different Google account")}</Button>
      </CardContent>
    </Card>
  );
}