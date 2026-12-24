import { redirect } from "next/navigation";
import { getAccessState } from "@/lib/auth/session";
import { getFamilyWithFeatures } from "@/server/queries/family";
import { isSupabaseConfigured } from "@/lib/env";
import { DISPLAY_ROLE_LABELS, getDisplayRole } from "@/lib/authorization/roles";
import { AppShell } from "@/components/layout/app-shell";
import { prisma } from "@/lib/prisma/client";
import { PreferencesEffects } from "@/components/core/preferences-effects";
import { RealtimeSync } from "@/components/core/realtime-sync";
import { StatusProvider } from "@/components/status/status-provider";
import { NotificationProvider } from "@/components/notifications/notification-provider";
import { hasPermission } from "@/lib/authorization/authorization";
import { readStatuses } from "@/server/status";
import { LocaleSync } from "@/components/i18n/locale-sync";
import { getT } from "@/lib/i18n/server";

export default async function FamilyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // First-run guard: without Supabase credentials we cannot resolve the
  // session, so we point the operator at the setup guide.
  if (!isSupabaseConfigured()) {
    redirect("/setup");
  }

  const access = await getAccessState();
  if (access.status === "unauthenticated") {
    redirect("/login");
  }
  if (access.status === "denied") {
    redirect("/access-denied");
  }

  const t = await getT();
  const { user, membership } = access;
  const [profile, family, statuses, unread] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      include: { settings: true },
    }),
    getFamilyWithFeatures(membership.familyId),
    // Never worth losing the page for; the browser asks again right away.
    readStatuses(access).catch(() => {
      console.error("[status] could not be read");
      return null;
    }),
    hasPermission(membership, "notifications.read")
      ? prisma.notification.count({ where: { userId: user.id, familyId: membership.familyId, readAt: null, pushOnly: false } })
      : 0,
  ]);
  if (!family) {
    redirect("/access-denied");
  }

  const { internalRole } = membership;
  const isAdmin =
    internalRole === "FAMILY_CHIEF" ||
    internalRole === "HIDDEN_ADMIN" ||
    internalRole === "CO_FAMILY_CHIEF";

  return (
    <StatusProvider initial={statuses}>
      <NotificationProvider userId={user.id} initialUnread={unread}>
      <AppShell
        user={{
          name: profile?.displayName ?? user.email ?? t("Family member"),
          email: user.email ?? "",
          avatarUrl:
            profile?.avatarUrl ??
            (typeof user.user_metadata?.avatar_url === "string"
              ? user.user_metadata.avatar_url
              : null),
          displayRoleLabel:
            DISPLAY_ROLE_LABELS[getDisplayRole(membership.internalRole)],
        }}
        familyName={family.name}
        isAdmin={isAdmin}
        enabledFeatures={[...family.features]}
      >
        <RealtimeSync familyId={membership.familyId} />
        <LocaleSync language={profile?.language} />
        <PreferencesEffects
          theme={profile?.settings?.theme ?? "system"}
          density={profile?.settings?.density ?? "comfortable"}
          accessibility={
            (profile?.settings?.accessibilityJson ?? {}) as Record<
              string,
              unknown
            >
          }
        />
        {children}
      </AppShell>
      </NotificationProvider>
    </StatusProvider>
  );
}
