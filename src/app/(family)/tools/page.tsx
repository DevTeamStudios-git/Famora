import Link from "next/link";
import { modules } from "@/lib/workspace";
import { requireAccess } from "@/server/workspace-access";
import { hasPermission } from "@/lib/authorization/authorization";
import { prisma } from "@/lib/prisma/client";
import { getT } from "@/lib/i18n/server";
import { TOOL_APPS } from "@/lib/tools/catalog";

const playroom = {
  title: "Playroom",
  path: "/games",
  feature: "games",
  read: "games.read" as const,
};
const shared = {
  title: "Shared (section)",
  path: "/shared",
  feature: "shared",
  read: "shared.read" as const,
};
export default async function Page() {
  const t = await getT();
  const access = await requireAccess();
  const flags = await prisma.familyFeature.findMany({
    where: { familyId: access.familyId, enabled: false },
    select: { key: true },
  });
  return (
    <div className="space-y-5">
      <h1 className="text-[26px] font-medium leading-tight">{t("Family Tools")}</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[...TOOL_APPS.filter((tool) => tool.ready), ...Object.values(modules), shared, playroom]
          .filter(
            (m) =>
              // The personal tools hold only a member's own things.
              (!("read" in m) || hasPermission(access.membership, m.read)) &&
              !flags.some((f) => f.key === m.feature),
          )
          .map((m) => (
            <Link
              key={m.path}
              className="rounded-xl border bg-card p-6 font-medium transition-colors hover:bg-accent"
              href={m.path}
            >
              {t(m.title)}
              <span className="float-right" aria-hidden>
                →
              </span>
            </Link>
          ))}
      </div>
    </div>
  );
}
