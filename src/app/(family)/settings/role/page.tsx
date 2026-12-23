import { notFound } from "next/navigation";
import { getAccessState } from "@/lib/auth/session";
import { INTERNAL_ROLE_LABELS, getDisplayRoleLabel } from "@/lib/authorization/roles";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PERMISSIONS, PERMISSION_GROUPS } from "@/lib/authorization/permissions";
import { resolveEffectivePermissions } from "@/lib/authorization/authorization";
import { getT } from "@/lib/i18n/server";

/**
 * My Role & Permissions (§43.16).
 *
 * This is the ONLY interface where the "Hidden Admin" designation may appear,
 * and only to the user who holds it. It is marked as confidential and is
 * strictly private (§43.17–§43.19). The information is rendered server-side;
 * no other member can ever view this page as the holder.
 */
export default async function MyRoleAndPermissionsPage() {
  const t = await getT();
  const access = await getAccessState();
  if (access.status !== "authorized") return notFound();

  const { membership } = access;
  const hidden = membership.internalRole === "HIDDEN_ADMIN";
  const permissions = resolveEffectivePermissions(membership);

  const visiblePermissions = hidden
    ? Object.entries(PERMISSION_GROUPS)
    : Object.entries(PERMISSION_GROUPS);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-medium leading-tight">
          {t("My Role & Permissions")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("Your private role information. Only visible to you.")}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("Your internal role")}</CardTitle>
          <CardDescription>
            {t("The role the Famora authorization system uses for your account.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-2">
          {hidden ? (
            <Badge variant="default">{t("Hidden Admin")}</Badge>
          ) : (
            <Badge variant="secondary">
              {t(INTERNAL_ROLE_LABELS[membership.internalRole])}
            </Badge>
          )}
          {hidden ? (
            <p className="text-xs text-muted-foreground">
              {t("This information is private and visible only to you.")}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {!hidden ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("What others see")}</CardTitle>
            <CardDescription>
              {t("Your public role as shown to family members.")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Badge variant="outline">{t(getDisplayRoleLabel(membership.internalRole))}</Badge>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("Your permissions")}</CardTitle>
          <CardDescription>
            {hidden
              ? t("As a Hidden Admin you carry the full Family Manager permission set.")
              : t("Permissions granted by your current role and family configuration.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {visiblePermissions.map(([group, keys]) => {
            const granted = keys.filter((key) => permissions.has(key));
            if (granted.length === 0) return null;
            return (
              <div key={group}>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">
                  {t(group === "Shared" ? "Shared (section)" : group)}
                </h3>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {granted.map((key) => (
                    <li key={key} className="flex items-center gap-2 text-sm">
                      <span className="text-primary">✓</span>
                      <span>{t(PERMISSIONS[key])}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("Security notice")}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {hidden ? (
            <p>
              {t("Your administrative status is confidential. It is never shown to other members — not in chat, members, tasks, presence, search, notifications, or the Admin Panel itself. If you lose the role, this page updates immediately.")}
            </p>
          ) : (
            <p>
              {t("Role changes take effect immediately and are enforced server-side.")}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}