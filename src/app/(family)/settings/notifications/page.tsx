import { requireAccess } from "@/server/workspace-access";
import { readNotificationSettings } from "@/server/notification-settings";
import { NotificationSettingsForm } from "@/components/notifications/notification-settings";
import { getT } from "@/lib/i18n/server";

export default async function Page() {
  const t = await getT();
  const settings = await readNotificationSettings(await requireAccess());
  return (
    <div className="max-w-xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-[26px] font-medium leading-tight">{t("Notifications")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Choose what reaches you in Famora, on the web and in the Android app.")}
        </p>
      </div>
      <NotificationSettingsForm initial={settings} />
    </div>
  );
}
