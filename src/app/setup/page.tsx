import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";
import { redirect } from "next/navigation";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Setup required") };
}

export default async function SetupPage() {
  const t = await getT();
  if (isSupabaseConfigured()) {
    redirect("/login");
  }

  const steps = [
    t("Create a Supabase project and enable Google OAuth."),
    t("Copy the project URL and anon key into your .env (see .env.example)."),
    t("Run `pnpm prisma migrate dev` to create the schema."),
    t("Run `pnpm prisma db seed` (or the Supabase seed) to load the initial family whitelist."),
    t("Run `pnpm dev` and sign in with an approved Google account."),
  ];

  return (
    <div className="mx-auto w-full max-w-2xl pt-16">
      <Card>
        <CardHeader>
          <CardTitle>{t("Famora is not configured yet")}</CardTitle>
          <CardDescription>
            {t("Supabase credentials are missing. Add them to your environment and restart the dev server.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}