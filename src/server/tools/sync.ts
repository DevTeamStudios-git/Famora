import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma/client";
import type { Prisma } from "@/generated/prisma/client";
import {
  RECORD_LIMITS,
  TOOLS,
  sameJson,
  type RecordData,
  type RemoteRecord,
  type SyncResponse,
} from "@/lib/tools/records";

const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const changeSchema = z.object({
  id: z.uuid(),
  tool: z.enum(TOOLS),
  kind: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  data: z
    .record(z.string().max(200), z.json())
    .refine((data) => size(data) <= RECORD_LIMITS.dataBytes, "This item is too large to save.")
    // Postgres cannot store this character.
    .refine((data) => !JSON.stringify(data).includes("\\u0000"), "This item has unsupported characters.")
    .nullable(),
  base: z.number().int().min(0).max(2 ** 31 - 1),
  editedAt: z.number().int().min(0).max(8.64e15),
});
export const syncSchema = z.object({
  since: z.number().int().min(0).max(2 ** 31 - 1),
  changes: z.array(changeSchema).max(RECORD_LIMITS.changes),
});

export class ToolSyncError extends Error {}

type Row = {
  id: string; tool: string; kind: string; data: Prisma.JsonValue; rev: number; editedAt: Date; deletedAt: Date | null;
};
const project = (row: Row): RemoteRecord => ({
  id: row.id,
  tool: row.tool as RemoteRecord["tool"],
  kind: row.kind,
  data: row.deletedAt ? null : (row.data as RecordData),
  rev: row.rev,
  editedAt: row.editedAt.getTime(),
});

/**
 * Takes a member's changes and gives back everything their device has not seen.
 * The caller resolves who the member is; nothing here trusts the request for it.
 */
export async function syncToolRecords(userId: string, raw: unknown): Promise<SyncResponse> {
  const input = syncSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    // One device at a time for each member, so a rev is never seen before a
    // smaller one: a device asking for "newer than 12" would miss it for good.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`tools:${userId}`}, 0))`;
    const latest = await tx.toolRecord.aggregate({ where: { userId }, _max: { rev: true } });
    let rev = latest._max.rev ?? 0;
    // A cursor from before the data was reset: start over.
    const since = input.since > rev ? 0 : input.since;

    const ids = [...new Set(input.changes.map((change) => change.id))];
    const known = new Map<string, Row>(
      ids.length ? (await tx.toolRecord.findMany({ where: { userId, id: { in: ids } } })).map((row) => [row.id, row]) : [],
    );
    const added = ids.filter((id) => !known.has(id)).length;
    if (added && (await tx.toolRecord.count({ where: { userId, deletedAt: null } })) + added > RECORD_LIMITS.perMember)
      throw new ToolSyncError("Your tools are full. Delete some history first.");

    const accepted: SyncResponse["accepted"] = [];
    const conflicts = new Set<string>();
    for (const change of input.changes) {
      const row = known.get(change.id);
      const data = (change.data ?? {}) as Prisma.InputJsonObject;
      const deletedAt = change.data ? null : new Date();
      if (row && row.rev !== change.base) {
        // The same change again, because the answer to the first got lost.
        const repeated =
          row.editedAt.getTime() === change.editedAt &&
          !row.deletedAt === !deletedAt &&
          sameJson(project(row).data, change.data as RecordData | null);
        if (repeated) accepted.push({ id: change.id, rev: row.rev });
        else conflicts.add(change.id);
        continue;
      }
      // Made and deleted again before it ever got here.
      if (!row && !change.data) {
        accepted.push({ id: change.id, rev: 0 });
        continue;
      }
      // What a record is never changes, or it would show up in another tool.
      if (row && (row.tool !== change.tool || row.kind !== change.kind))
        throw new ToolSyncError("This item belongs to another tool.");
      const values = { data, rev: ++rev, editedAt: new Date(change.editedAt), deletedAt };
      const saved = row
        ? await tx.toolRecord.update({ where: { userId_id: { userId, id: change.id } }, data: values })
        : await tx.toolRecord.create({ data: { userId, id: change.id, tool: change.tool, kind: change.kind, ...values } });
      known.set(change.id, saved);
      conflicts.delete(change.id);
      accepted.push({ id: change.id, rev });
    }

    const rows = await tx.toolRecord.findMany({
      where: { userId, rev: { gt: since } },
      orderBy: { rev: "asc" },
      take: RECORD_LIMITS.page + 1,
    });
    let room: number = RECORD_LIMITS.pageBytes;
    const page = rows.slice(0, RECORD_LIMITS.page).filter((row, index) => (room -= size(row.data)) > 0 || !index);
    const included = new Set(page.map((row) => row.id));
    return {
      accepted,
      records: [...page, ...[...conflicts].filter((id) => !included.has(id)).map((id) => known.get(id)!)].map(project),
      cursor: page.at(-1)?.rev ?? since,
      more: rows.length > page.length,
    };
  }, { timeout: 15_000 });
}
