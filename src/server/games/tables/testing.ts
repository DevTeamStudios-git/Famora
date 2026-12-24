// Test helpers for table games: a small in-memory stand-in for the Prisma
// calls the table core makes, with real row locks and rollback, and a toy
// engine whose hidden cards are easy to search for.

import { GameError } from "@/server/games/access";
import type { GameEngine, Step } from "@/server/games/tables/engine";

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

/** Supports the operators the table code uses, and refuses any other. */
function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (want === undefined) return true;
    const have = row[key];
    if (want === null || typeof want !== "object" || want instanceof Date) return have === want;
    const rule = want as Where;
    if ("in" in rule) return (rule.in as unknown[]).includes(have);
    if ("not" in rule) return have !== rule.not;
    // A compound key such as tableId_moveId.
    if (key.includes("_")) return matches(row, rule);
    throw new Error(`The test database does not know ${key}: ${JSON.stringify(rule)}`);
  });
}

export function createTestDb(options: { now: () => Date }) {
  const data: Record<string, Row[]> = {
    gameTable: [], gameSeat: [], gameInvitation: [], gameMove: [], gameState: [],
    gameBlock: [], familyMember: [], quizSession: [], familyFeature: [], notification: [], auditLog: [],
  };
  const published: { tableId: unknown; stateVersion: unknown }[] = [];
  const locks = new Map<string, Promise<void>>();
  let counter = 0;
  const uuid = () => `00000000-0000-4000-9000-${String(++counter).padStart(12, "0")}`;
  const unique: Record<string, string[][]> = {
    gameTable: [["code"], ["rematchOfId"]],
    gameSeat: [["tableId", "memberId"], ["tableId", "seat"]],
    gameInvitation: [["tableId", "memberId"]],
    gameBlock: [["hostMemberId", "memberId"]],
    gameMove: [["tableId", "sequence"], ["tableId", "moveId"]],
  };
  const defaults: Record<string, () => Row> = {
    gameTable: () => ({
      randomNames: false,
      status: "LOBBY", stateVersion: 0, moveCount: 0, turnSeats: [], deadlineAt: null, result: null,
      rematchOfId: null, startedAt: null, finishedAt: null, updatedAt: options.now(),
    }),
    gameSeat: () => ({
      status: "SEATED", ready: false, disguised: false, avatarPath: null, avatarConfig: null, score: 0, outcome: null,
      missedTurns: 0, lastReaction: null, lastReactionAt: null,
    }),
    notification: () => ({ readAt: null, groupKey: null }),
    gameInvitation: () => ({ status: "PENDING", createdAt: options.now(), answeredAt: null }),
  };

  function withRelations(model: string, row: Row): Row {
    const names = (memberId: unknown) => data.familyMember.find((member) => member.id === memberId);
    if (model === "gameBlock") return { ...row, member: names(row.memberId) };
    if (model !== "gameTable") return { ...row };
    const rematch = data.gameTable.find((table) => table.rematchOfId === row.id);
    return {
      ...row,
      seats: data.gameSeat.filter((seat) => seat.tableId === row.id).map((seat) => ({ ...seat, member: names(seat.memberId) })),
      host: { blockedPlayers: data.gameBlock.filter((block) => block.hostMemberId === row.hostMemberId).map((block) => ({ ...block })) },
      invitations: data.gameInvitation
        .filter((invitation) => invitation.tableId === row.id)
        .map((invitation) => ({ ...invitation, member: names(invitation.memberId) })),
      rematch: rematch ? { id: rematch.id, status: rematch.status } : null,
    };
  }

  function client(undo: (() => void)[]) {
    const model = (name: string) => {
      const rows = data[name];
      const check = (row: Row) => {
        for (const keys of unique[name] ?? [])
          if (keys.every((key) => row[key] != null) && rows.some((other) => other !== row && keys.every((key) => other[key] === row[key])))
            throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
      };
      const write = (row: Row, patch: Row) => {
        const before = { ...row };
        const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
        Object.assign(row, clean);
        undo.push(() => Object.assign(row, before));
        check(row);
        return withRelations(name, row);
      };
      const create = (values: Row) => {
        const row: Row = { ...(name === "gameState" ? {} : { id: uuid() }), ...defaults[name]?.() };
        Object.assign(row, Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)));
        rows.push(row);
        undo.push(() => rows.splice(rows.indexOf(row), 1));
        check(row);
        return withRelations(name, row);
      };
      const find = (where?: Where) => rows.filter((row) => matches(row, where));
      const one = async ({ where }: { where: Where }) => {
        const row = find(where)[0];
        return row ? withRelations(name, row) : null;
      };
      return {
        findFirst: one,
        findUnique: one,
        findMany: async ({ where }: { where?: Where } = {}) => find(where).map((row) => withRelations(name, row)),
        count: async ({ where }: { where?: Where } = {}) => find(where).length,
        create: async ({ data: values }: { data: Row }) => create(values),
        createMany: async ({ data: list }: { data: Row[] }) => ({ count: list.map(create).length }),
        update: async ({ where, data: patch }: { where: Where; data: Row }) => {
          const row = find(where)[0];
          if (!row) throw Object.assign(new Error("Record not found"), { code: "P2025" });
          return write(row, patch);
        },
        updateMany: async ({ where, data: patch }: { where: Where; data: Row }) => {
          const list = find(where);
          list.forEach((row) => write(row, patch));
          return { count: list.length };
        },
        upsert: async ({ where, create: values, update }: { where: Where; create: Row; update: Row }) => {
          const row = find(where)[0];
          return row ? write(row, update) : create(values);
        },
        deleteMany: async ({ where }: { where: Where }) => {
          const list = find(where);
          for (const row of list) {
            rows.splice(rows.indexOf(row), 1);
            undo.push(() => rows.push(row));
          }
          return { count: list.length };
        },
      };
    };
    return Object.fromEntries(Object.keys(data).map((name) => [name, model(name)]));
  }

  async function $transaction<T>(body: (tx: unknown) => Promise<T>): Promise<T> {
    const undo: (() => void)[] = [];
    const held: (() => void)[] = [];
    const sent: typeof published = [];
    const tx = {
      ...client(undo),
      userNotificationPreference: { findMany: async () => [] },
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("?");
        if (sql.includes("clock_timestamp")) return [{ now: options.now() }];
        if (!sql.includes("game_tables") || !sql.includes("for update")) throw new Error(`Unknown query: ${sql}`);
        const id = String(values[0]);
        while (locks.has(id)) await locks.get(id);
        let release = () => {};
        locks.set(id, new Promise<void>((resolve) => (release = resolve)));
        held.push(() => {
          locks.delete(id);
          release();
        });
        return [];
      },
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        if (!strings.join("?").includes("famora_game_notify")) throw new Error("Unknown statement");
        sent.push({ tableId: values[0], stateVersion: values[1] });
        return 1;
      },
    };
    try {
      const result = await body(tx);
      published.push(...sent); // Realtime messages leave on commit.
      return result;
    } catch (error) {
      undo.reverse().forEach((revert) => revert());
      throw error;
    } finally {
      held.forEach((release) => release());
    }
  }

  return { data, published, prisma: { ...client([]), $transaction } };
}

// --- Toy game: add 1 to 3 to a shared total; whoever reaches ten wins. ------

export const TOY_TURN_MS = 60_000;
type ToyState = { seats: number[]; turn: number; total: number; hands: Record<string, string>; deck: string[] };
type ToyMove = { add: number };

const toyStep = (state: ToyState, now: Date, log: Step<ToyState>["log"], result: Step<ToyState>["result"] = null): Step<ToyState> => ({
  state,
  log,
  turnSeats: [state.turn],
  deadlineAt: new Date(now.getTime() + TOY_TURN_MS),
  result,
});
const nextSeat = (state: ToyState) => state.seats[(state.seats.indexOf(state.turn) + 1) % state.seats.length];

export const toyEngine: GameEngine<ToyState, ToyMove> = {
  parseSettings: (raw) => ({ goal: (raw as { goal?: number }).goal ?? 10 }),
  start: (seats, _settings, { now }) =>
    toyStep(
      {
        seats,
        turn: seats[0],
        total: 0,
        hands: Object.fromEntries(seats.map((seat) => [seat, `SECRET-HAND-${seat}`])),
        deck: ["SECRET-DECK"],
      },
      now,
      [{ type: "START", seat: null, payload: {} }],
    ),
  parseMove: (raw) => raw as ToyMove,
  move: (state, seat, { add }, { now }) => {
    if (![1, 2, 3].includes(add)) throw new GameError("That move isn't allowed.");
    const next = { ...state, total: state.total + add, turn: nextSeat(state) };
    return toyStep(next, now, [{ type: "ADD", seat, payload: { add } }], next.total >= 10 ? { reason: "GOAL", winners: [seat] } : null);
  },
  timeout: (state, { now }) => toyStep({ ...state, turn: nextSeat(state) }, now, [{ type: "TIMEOUT", seat: state.turn, payload: {} }]),
  leave: (state, seat, { now }) => {
    const seats = state.seats.filter((other) => other !== seat);
    const next = { ...state, turn: state.turn === seat ? nextSeat(state) : state.turn, seats };
    return toyStep(next, now, [{ type: "LEAVE", seat, payload: {} }], seats.length === 1 ? { reason: "LEFT", winners: seats } : null);
  },
  view: (state, seat) => ({
    total: state.total,
    deck: state.deck.length,
    hand: seat === null ? null : (state.hands[seat] ?? null),
  }),
};
