import { DISPLAY_ROLE_LABELS } from "@/lib/authorization/roles";
import { listFamilyMembers } from "@/server/queries/members";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initialsOf } from "@/lib/initials";
export default async function Page() {
  const members = await listFamilyMembers();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Family Members</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {members.map((m) => (
          <article
            className="space-y-2 rounded-xl border bg-card p-5"
            key={m.id}
          >
            <div className="flex items-center gap-3">
              <Avatar>
                {m.user.avatarUrl ? (
                  <AvatarImage src={m.user.avatarUrl} alt="" />
                ) : null}
                <AvatarFallback>
                  {initialsOf(m.user.displayName)}
                </AvatarFallback>
              </Avatar>
              <div>
                <h2 className="font-semibold">{m.user.displayName}</h2>
                <p className="text-xs text-muted-foreground">
                  {DISPLAY_ROLE_LABELS[m.displayRole]}
                </p>
              </div>
            </div>
            <p className="text-sm">{m.user.bio}</p>
          </article>
        ))}
      </div>
      {members.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <h2 className="font-medium">No members to show yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Family members appear here after their first sign-in.
          </p>
        </div>
      ) : null}
    </div>
  );
}
