"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";
import { FamoraMark } from "@/components/layout/famora-mark";
import { useT } from "@/lib/i18n/client";
import { forgetTools } from "@/components/tools/offline";

export default function LoginPage() {
  const t = useT();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Every way of signing out ends on this page.
  useEffect(() => void forgetTools().catch(() => {}), []);

  async function signInWithGoogle() {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseBrowserClient();
      // PKCE cookies belong to the browser's current origin. Server-only env
      // overrides are unavailable here, and build-time localhost values must
      // never send a hosted sign-in back to the user's computer.
      // A same-site path to return to after sign-in (validated again by the callback).
      const next = new URLSearchParams(window.location.search).get("next");
      const safeNext = next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : null;
      const redirectTo = `${window.location.origin}/auth/callback${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (oauthError) setError(oauthError.message);
    } catch {
      if (!isSupabaseConfigured()) {
        setError(
          t("Sign in is not available because the app is not configured yet."),
        );
        router.push("/setup");
      } else {
        setError(
          t("Could not start Google sign-in. Check your connection and try again."),
        );
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader className="items-center text-center">
        <FamoraMark className="mb-2 size-10 text-lg" />
        <CardTitle className="text-[22px]">{t("Welcome to Famora")}</CardTitle>
        <CardDescription>
          {t("Your private family home for chats, calendars, tasks and memories. Sign in with a Google account approved by your family.")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button
          className="w-full"
          variant="outline"
          loading={loading}
          onClick={signInWithGoogle}
        >
          {/* Google brand glyph (provider identity, not app theme) */}
          <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18A10.96 10.96 0 0 0 1 12c0 1.77.43 3.45 1.18 4.94l3.66-2.84z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          {t("Continue with Google")}</Button>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <p className="text-center text-xs text-muted-foreground">
          {t("Famora is private: only Google accounts approved by your Family Chief can access this family.")}</p>
        <div className="border-t border-border pt-4">
          <Link
            href="/download"
            className="flex items-center justify-center gap-2 rounded-md text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Download className="size-4" aria-hidden />
            {t("Download apps")}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
