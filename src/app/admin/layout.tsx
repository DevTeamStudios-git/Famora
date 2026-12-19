import { redirect } from "next/navigation";
import { getAccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import { AdminNav } from "@/components/layout/admin-nav";
import { RealtimeSync } from "@/components/core/realtime-sync";
import { getT } from "@/lib/i18n/server";

/**
 * Admin Panel layout — the server gate. Only members with the
 * `admin_panel.access` permission may enter. Co-Chief / Hidden Admin privilege
 * is verified here and by every server action; the frontend is never the only
 * enforcement layer (§40, §40.18).
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = await getT();
  const access = await getAccessState();
  if (access.status !== "authorized") redirect("/login");
  if (!hasPermission(access.membership, "admin_panel.access")) redirect("/");

  return (
    <div className="flex flex-col gap-6 md:flex-row md:gap-10">
      <RealtimeSync familyId={access.familyId} />
      <aside className="w-full shrink-0 md:sticky md:top-[calc(var(--topbar-height)+1.5rem)] md:w-56 md:self-start">
        <div className="mb-2 hidden px-2.5 text-xs font-medium text-muted-foreground md:block">
          {t("Admin Panel")}</div>
        <AdminNav />
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}