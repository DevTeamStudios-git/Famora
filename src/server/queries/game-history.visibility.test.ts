// @vitest-environment node
//
// Who the leaderboard looks up, checked against the SQL Prisma really sends:
// it rewrites some filters (an `{}` inside `OR` is dropped), so asserting on
// the `where` object alone cannot tell. No database is involved.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InternalRole } from "@/lib/authorization/roles";

const m = vi.hoisted(() => ({
  role: "MEMBER" as InternalRole,
  queries: [] as { sql: string; args: unknown[] }[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma/client", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  // Records each query and answers it with no rows.
  const connection = {
    provider: "postgres" as const,
    adapterName: "recorder",
    queryRaw: async (query: { sql: string; args: unknown[] }) => {
      m.queries.push(query);
      return { columnNames: [], columnTypes: [], rows: [] };
    },
    executeRaw: async () => 0,
    executeScript: async () => {},
    startTransaction: async () => {
      throw new Error("The leaderboard needs no transaction.");
    },
    dispose: async () => {},
  };
  const adapter = { provider: "postgres" as const, adapterName: "recorder", connect: async () => connection };
  return { prisma: new PrismaClient({ adapter }) };
});
vi.mock("@/server/games/access", () => ({
  requireGameAccess: async () => ({ familyId: "fam", memberId: "ana", internalRole: m.role }),
  isGameEnabled: async () => true,
}));
vi.mock("@/server/games/tables/engine", () => ({ playableTableGames: () => ["CHESS", "UNO"] }));
vi.mock("@/server/queries/games", () => ({ listRecentGames: async () => [] }));

import { getGameHistory } from "@/server/queries/game-history";

async function memberLookup(role: InternalRole) {
  m.role = role;
  await getGameHistory();
  const query = m.queries.find(({ sql }) => /FROM "public"\."family_members"/.test(sql))!;
  return { where: query.sql.split(" WHERE ")[1].replaceAll(`"public"."family_members".`, ""), args: query.args };
}

beforeEach(() => {
  m.queries = [];
});

describe("leaderboard visibility", () => {
  it("looks up every active member for a hidden admin", async () => {
    const { where, args } = await memberLookup("HIDDEN_ADMIN");
    expect(where).toContain(`"familyId" = $1`);
    expect(where).toContain(`"status"`);
    expect(where).not.toContain(`"id" =`);
    expect(where).not.toContain(`"internalRole"`);
    expect(args).not.toContain("ana");
  });

  it.each(["MEMBER", "FAMILY_CHIEF", "CO_FAMILY_CHIEF"] as const)(
    "looks up a %s themself and everyone who is not hidden",
    async (role) => {
      const { where, args } = await memberLookup(role);
      expect(where).toMatch(/\("id" = \$\d+ OR "internalRole" <> /);
      expect(args).toContain("ana");
      expect(args).toContain("HIDDEN_ADMIN");
    },
  );
});
