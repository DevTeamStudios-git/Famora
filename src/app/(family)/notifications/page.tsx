import Link from "next/link";
import { Settings } from "lucide-react";
import { requireAccess } from "@/server/workspace-access";
import { listNotifications } from "@/server/notification-settings";
import { NotificationList } from "@/components/notifications/notification-list";
import { Button } from "@/components/ui/button";
import { getT } from "@/lib/i18n/server";

export default async function Page() {
  const t = await getT();
  const access = await requireAccess("notifications.read");
  const items = await listNotifications(access);
  return (
    <div className="space-y-5">
      <div className="flex max-w-2xl items-center justify-between gap-3">
        <h1 className="text-[26px] font-medium leading-tight">{t("Notifications")}</h1>
        <Button variant="ghost" size="sm" asChild>
          <Link href="/settings/notifications">
            <Settings className="size-4" aria-hidden /> {t("Settings")}
          </Link>
        </Button>
      </div>
      <NotificationList items={items} />
    </div>
  );
}
