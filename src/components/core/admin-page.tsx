import Link from "next/link";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { requireAccess } from "@/server/workspace-access";
import { prisma } from "@/lib/prisma/client";
import { listAuditEntries } from "@/server/queries/audit";
import { administer } from "@/server/actions/admin";
import { ActionForm } from "@/components/core/action-form";
import { FormField } from "@/components/core/workspace";
import { WorkspacePage } from "@/components/core/workspace-page";
import {
  PERMISSIONS,
  type PermissionKey,
} from "@/lib/authorization/permissions";
import { hasPermission } from "@/lib/authorization/authorization";
import { getDisplayRoleLabel } from "@/lib/authorization/roles";
import { FEATURE_KEYS_LIST, FEATURE_LABELS } from "@/lib/realtime/registry";
import { getT } from "@/lib/i18n/server";

const required: Record<string, PermissionKey> = {
  overview: "admin_panel.access",
  access: "whitelist.read",
  members: "members.read",
  roles: "members.change_role",
  tools: "tools.manage",
  family: "family.update",
  chat: "chat.moderate",
  moderation: "chat.moderate",
  "audit-log": "audit.read",
  security: "security.manage",
  notifications: "tools.manage",
  agenda: "agenda.manage",
  files: "files.manage",
  announcements: "announcements.manage",
};
async function Confirmation() {
  const t = await getT();
  return (
    <FormField
      field={{
        name: "confirmation",
        label: t("Type CONFIRM to approve this access change"),
        required: true,
      }}
    />
  );
}
export async function AdminPage({ section }: { section: string }) {
  const t = await getT();
  const access = await requireAccess(required[section] ?? "admin_panel.access");
  const familyId = access.familyId;
  if (section === "announcements" || section === "files")
    return <WorkspacePage kind={section} />;
  if (section === "agenda")
    return (
      <div className="space-y-4">
        <h1 className="text-[26px] font-medium leading-tight">{t("Agenda Management")}</h1>
        <p>{t("Manage events and calendars in the family agenda.")}</p>
        <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/agenda">
          {t("Open agenda")}
        </Link>
      </div>
    );
  if (section === "access") {
    const rows = await prisma.familyWhitelistEntry.findMany({
      where: { familyId, ...visibleMemberFilter(access.internalRole) },
      select: { id: true, email: true, status: true, internalRole: true },
      orderBy: { email: "asc" },
    });
    return (
      <div className="space-y-6">
        <h1 className="text-[26px] font-medium leading-tight">{t("Family Access")}</h1>
        {hasPermission(access.membership, "whitelist.add") && (
          <ActionForm
            action={administer.bind(null, "whitelist")}
            submit={t("Approve Google account")}
          >
            <FormField
              field={{
                name: "email",
                label: t("Google email"),
                type: "email",
                required: true,
              }}
            />
            <FormField
              field={{
                name: "role",
                label: t("Role"),
                options: ["MEMBER", "CO_FAMILY_CHIEF", "FAMILY_CHIEF"],
              }}
            />
          </ActionForm>
        )}
        {rows.map((r) => (
          <article key={r.id} className="space-y-3 rounded-xl border bg-card p-4">
            <p className="font-medium">{r.email}</p>
            <p className="text-sm">
              {t(getDisplayRoleLabel(r.internalRole))} · {t(r.status)}
            </p>
            {hasPermission(access.membership, "whitelist.disable") &&
              r.internalRole !== "FAMILY_CHIEF" &&
              r.internalRole !== "HIDDEN_ADMIN" && (
                <details>
                  <summary className="cursor-pointer text-sm text-primary">
                    {t("Change access")}
                  </summary>
                  <ActionForm action={administer.bind(null, "access")}>
                    <input type="hidden" name="id" value={r.id} />
                    <FormField
                      field={{
                        name: "status",
                        label: t("Access"),
                        options: ["ACTIVE", "DISABLED"],
                      }}
                      value={r.status}
                    />
                    <Confirmation />
                  </ActionForm>
                </details>
              )}
          </article>
        ))}
      </div>
    );
  }
  if (section === "members" || section === "roles") {
    const members = await prisma.familyMember.findMany({
      where: { familyId, ...visibleMemberFilter(access.internalRole) },
      select: {
        id: true,
        status: true,
        internalRole: true,
        user: { select: { displayName: true } },
        grants: { select: { permission: true, granted: true } },
      },
      orderBy: { joinedAt: "asc" },
    });
    return (
      <div className="space-y-5">
        <h1 className="text-[26px] font-medium leading-tight">
          {section === "roles" ? t("Roles & Permissions") : t("Member Management")}
        </h1>
        {members.map((m) => (
          <article key={m.id} className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="font-medium">{m.user.displayName}</h2>
            <p className="text-sm">
              {t(getDisplayRoleLabel(m.internalRole))} · {t(m.status)}
            </p>
            {m.internalRole !== "FAMILY_CHIEF" && m.internalRole !== "HIDDEN_ADMIN" && m.id !== access.memberId && (
              <>
                {section === "members" &&
                  hasPermission(access.membership, "members.disable") && (
                    <details>
                      <summary className="cursor-pointer text-sm text-primary">
                        {t("Change access")}
                      </summary>
                      <ActionForm action={administer.bind(null, "member")}>
                        <input type="hidden" name="id" value={m.id} />
                        <FormField
                          field={{
                            name: "status",
                            label: t("Access"),
                            options: ["ACTIVE", "DISABLED"],
                          }}
                          value={m.status}
                        />
                        <Confirmation />
                      </ActionForm>
                    </details>
                  )}
                {section === "roles" && (
                  <>
                    <ActionForm action={administer.bind(null, "role")}>
                      <input type="hidden" name="id" value={m.id} />
                      <FormField
                        field={{
                          name: "role",
                          label: t("Role"),
                          options: [
                            "MEMBER",
                            "CO_FAMILY_CHIEF",
                            "FAMILY_CHIEF",
                          ],
                        }}
                        value={m.internalRole}
                      />
                      <Confirmation />
                    </ActionForm>
                    <details>
                      <summary className="cursor-pointer text-sm text-primary">
                        {t("Permission overrides")}
                      </summary>
                      <p className="my-3 text-xs">
                        {m.grants
                          .map(
                            (g) =>
                              `${Object.hasOwn(PERMISSIONS, g.permission) ? t(PERMISSIONS[g.permission as keyof typeof PERMISSIONS]) : g.permission}: ${g.granted ? t("allowed") : t("denied")}`,
                          )
                          .join(" · ") || t("Using role defaults.")}
                      </p>
                      <ActionForm action={administer.bind(null, "grant")}>
                        <input type="hidden" name="id" value={m.id} />
                        <FormField
                          field={{
                            name: "permission",
                            label: t("Permission"),
                            options: Object.keys(PERMISSIONS).filter((p) =>
                              hasPermission(
                                access.membership,
                                p as PermissionKey,
                              ),
                            ),
                          }}
                        />
                        <FormField
                          field={{
                            name: "mode",
                            label: t("Override"),
                            options: ["default", "allow", "deny"],
                          }}
                        />
                        <Confirmation />
                      </ActionForm>
                    </details>
                  </>
                )}
              </>
            )}
          </article>
        ))}
      </div>
    );
  }
  if (section === "tools") {
    const flags = await prisma.familyFeature.findMany({ where: { familyId } });
    return (
      <div className="space-y-5">
        <h1 className="text-[26px] font-medium leading-tight">{t("Tools Management")}</h1>
        {FEATURE_KEYS_LIST.map((key) => (
          <ActionForm
            key={key}
            action={administer.bind(null, "feature")}
            className="rounded-xl border bg-card p-4"
          >
            <input type="hidden" name="key" value={key} />
            <FormField
              field={{
                name: "enabled",
                label: t("Enable {feature}", { feature: t(FEATURE_LABELS[key] ?? key) }),
                type: "checkbox",
              }}
              value={flags.find((f) => f.key === key)?.enabled ?? true}
            />
          </ActionForm>
        ))}
      </div>
    );
  }
  if (section === "family") {
    const family = await prisma.family.findUniqueOrThrow({
      where: { id: familyId },
    });
    return (
      <div className="max-w-xl space-y-5">
        <h1 className="text-[26px] font-medium leading-tight">{t("Family Settings")}</h1>
        <ActionForm action={administer.bind(null, "family")}>
          <FormField
            field={{ name: "name", label: t("Family name"), required: true }}
            value={family.name}
          />
          <FormField
            field={{
              name: "description",
              label: t("Description"),
              type: "textarea",
            }}
            value={family.description ?? ""}
          />
          <FormField
            field={{ name: "timezone", label: t("Time zone"), required: true }}
            value={family.timezone}
          />
        </ActionForm>
      </div>
    );
  }
  if (section === "chat" || section === "moderation") {
    const settings = await prisma.familySettings.findUnique({
      where: { familyId },
    });
    return (
      <div className="space-y-5">
        <h1 className="text-[26px] font-medium leading-tight">{t("Chat Management")}</h1>
        <ActionForm action={administer.bind(null, "chat")}>
          {(
            [
              ["chatEnabled", "Chat enabled"],
              ["dmsEnabled", "Direct messages enabled"],
              ["attachmentsEnabled", "Attachments enabled"],
              ["voiceMessagesEnabled", "Voice messages enabled"],
              ["reactionsEnabled", "Reactions enabled"],
            ] as const
          ).map(([name, label]) => (
            <FormField
              key={name}
              field={{
                name,
                label: t(label),
                type: "checkbox",
              }}
              value={settings?.[name] ?? true}
            />
          ))}
        </ActionForm>
        <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/chat">
          {t("Open chat to moderate messages")}
        </Link>
      </div>
    );
  }
  if (section === "audit-log") {
    const rows = await listAuditEntries(familyId);
    return (
      <div className="space-y-4">
        <h1 className="text-[26px] font-medium leading-tight">{t("Audit Log")}</h1>
        {rows.length === 0 && <p>{t("No administrative activity yet.")}</p>}
        {rows.map((r) => (
          <article className="rounded-lg border bg-card p-3 text-sm" key={r.id}>
            {r.action} · {r.result}
            <p className="text-xs text-muted-foreground">
              {r.actor} · {r.createdAt.toLocaleString()}
            </p>
          </article>
        ))}
      </div>
    );
  }
  if (section === "security")
    return (
      <div className="space-y-4">
        <h1 className="text-[26px] font-medium leading-tight">{t("Security")}</h1>
        <p className="text-sm">
          {t("Access requires an approved Google account and active family membership. All administrative changes are recorded.")}
        </p>
        <Link className="block font-medium text-primary underline-offset-4 hover:underline" href="/admin/access">
          {t("Manage approved accounts")}
        </Link>
        <Link className="block font-medium text-primary underline-offset-4 hover:underline" href="/admin/members">
          {t("Disable a member’s access")}
        </Link>
        <Link
          className="block font-medium text-primary underline-offset-4 hover:underline"
          href="/settings/sessions"
        >
          {t("Sign out your devices")}
        </Link>
      </div>
    );
  if (section === "notifications")
    return (
      <div className="space-y-4">
        <h1 className="text-[26px] font-medium leading-tight">{t("Notifications")}</h1>
        <p className="text-sm">
          {t("Members receive in-app notifications for direct messages and can manage their notification preferences.")}
        </p>
        <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/settings/notifications">
          {t("Manage your notification preferences")}
        </Link>
      </div>
    );
  const [members, tasks, files, events] = await Promise.all([
    prisma.familyMember.count({
      where: {
        familyId,
        status: "ACTIVE",
        ...visibleMemberFilter(access.internalRole),
      },
    }),
    prisma.task.count({
      where: { familyId, deletedAt: null, status: { not: "COMPLETED" } },
    }),
    prisma.file.count({ where: { familyId, deletedAt: null } }),
    prisma.calendarEvent.count({
      where: { familyId, deletedAt: null, visibility: "FAMILY" },
    }),
  ]);
  return (
    <div className="space-y-5">
      <h1 className="text-[26px] font-medium leading-tight">{t("Admin Overview")}</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries({
          [t("Active members")]: members,
          [t("Open tasks")]: tasks,
          [t("Files")]: files,
          [t("Family events")]: events,
        }).map(([label, count]) => (
          <div key={label} className="rounded-xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-[28px] font-medium tabular-nums">{count}</p>
          </div>
        ))}
      </div>
      <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/">
        {t("Return to family home")}
      </Link>
    </div>
  );
}
