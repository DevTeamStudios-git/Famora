import { DISPLAY_ROLE_LABELS } from "@/lib/authorization/roles";
import { listFamilyMembers } from "@/server/queries/members";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MemberStatus, MemberStatusText } from "@/components/status/status-dot";
import { initialsOf } from "@/lib/initials";
import { getT } from "@/lib/i18n/server";
export default async function Page() {
  const t = await getT();
  const members = await listFamilyMembers();
  const invitedCount = members.filter((m) => m.invited).length;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[26px] font-medium leading-tight">{t("Family Members")}</h1>
        {invitedCount > 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">
            {invitedCount === 1
              ? t("{count} invited person hasn’t signed in yet.", {
                  count: invitedCount,
                })
              : t("{count} invited people haven’t signed in yet.", {
                  count: invitedCount,
                })}
          </p>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {members.map((m) => (
          <article
            className={
              m.invited
                ? "space-y-2 rounded-xl border border-dashed bg-card/60 p-5"
                : "space-y-2 rounded-xl border bg-card p-5"
            }
            key={m.id}
          >
            <div className="flex items-center gap-3">
              <MemberStatus memberId={m.invited ? null : m.id}>
                <Avatar>
                  {m.user.avatarUrl ? (
                    <AvatarImage src={m.user.avatarUrl} alt="" />
                  ) : null}
                  <AvatarFallback>
                    {initialsOf(m.user.displayName)}
                  </AvatarFallback>
                </Avatar>
              </MemberStatus>
              <div className="min-w-0">
                <h2 className="truncate font-semibold">
                  {m.user.displayName}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t(DISPLAY_ROLE_LABELS[m.displayRole])}
                  {m.invited ? t("· Invited, not signed in yet") : null}
                </p>
                {m.invited ? null : (
                  <p className="break-words text-xs text-muted-foreground">
                    <MemberStatusText memberId={m.id} />
                  </p>
                )}
              </div>
            </div>
            {m.user.bio ? <p className="text-sm">{m.user.bio}</p> : null}
          </article>
        ))}
      </div>
      {members.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <h2 className="font-medium">{t("No members to show yet")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Approved family accounts appear here as invited until they sign in.")}</p>
        </div>
      ) : null}
    </div>
  );
}
