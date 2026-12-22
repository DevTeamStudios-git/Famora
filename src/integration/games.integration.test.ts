// Famora Play live integration test.
//
// Runs the real server actions against the live Supabase project: Prisma →
// Postgres (constraints, row locks, clock_timestamp), and the private
// `quiz:{sessionId}` Realtime topic with genuine subscriber JWTs. Only the
// request's identity (getAccessState) is substituted, because there is no
// Next.js request here; everything after it is the production code path.
//
// Uses disposable families and users and removes them afterwards.
// Run with: pnpm test:integration

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

import { env as nextEnv } from "@/lib/env";
import type { InternalRole } from "@/lib/authorization/roles";

type Access = {
  status: "authorized";
  user: { id: string; email: string };
  familyId: string;
  memberId: string;
  internalRole: InternalRole;
  displayRole: "MEMBER" | "FAMILY_CHIEF" | "CO_FAMILY_CHIEF";
  membership: {
    userId: string;
    familyId: string;
    memberId: string;
    internalRole: InternalRole;
    grants: Record<string, boolean>;
    membershipActive: boolean;
  };
};

const current = vi.hoisted(() => ({ access: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ getAccessState: async () => current.access }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { saveQuiz } from "@/server/actions/games";
import { removeUnusedQuizMedia } from "@/lib/storage/quiz-media";
import {
  createGameSession,
  hostGameAction,
  joinGameSession,
  rerollGameNamesAction,
  submitGameAnswer,
  syncGameSession,
  updateGameSettings,
} from "@/server/actions/game-session";
import { getResults, getSessionView, listRecentGames } from "@/server/queries/games";
import type { HostView, ParticipantView, SessionView } from "@/lib/games/projections";

const URL = nextEnv.NEXT_PUBLIC_SUPABASE_URL;
const ANON = nextEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SR = nextEnv.SUPABASE_SERVICE_ROLE_KEY;
const DIRECT_URL = nextEnv.DIRECT_URL;
const hasEnv = Boolean(URL && ANON && SR && DIRECT_URL && URL.startsWith("http"));

const admin = createClient(URL, SR);
const pg = new Client({ connectionString: DIRECT_URL });
const createdUserIds: string[] = [];
const createdFamilyIds: string[] = [];
const channels: ReturnType<SupabaseClient["channel"]>[] = [];
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Person = { access: Access; client: SupabaseClient; name: string };

async function signIn(email: string) {
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  createdUserIds.push(data.user.id);
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const { data: ver, error: verifyError } = await createClient(URL, ANON).auth.verifyOtp({
    type: "magiclink",
    token_hash: link.data.properties!.hashed_token,
  });
  if (verifyError || !ver.session) throw new Error(`verifyOtp failed: ${verifyError?.message}`);
  const client = createClient(URL, ANON);
  await client.auth.setSession({
    access_token: ver.session.access_token,
    refresh_token: ver.session.refresh_token,
  });
  return { client, userId: data.user.id, email };
}

async function createFamily(name: string) {
  const id = randomUUID();
  await pg.query(`insert into families (id, name) values ($1, $2)`, [id, name]);
  await pg.query(
    `insert into family_features (id, "familyId", key, enabled) values ($1, $2, 'games', true)`,
    [randomUUID(), id],
  );
  createdFamilyIds.push(id);
  return id;
}

async function person(familyId: string, name: string, internalRole: InternalRole = "MEMBER"): Promise<Person> {
  const { client, userId, email } = await signIn(`play-${randomUUID()}@famora.test`);
  await pg.query(
    `insert into users (id, email, "displayName") values ($1, $2, $3)
     on conflict (id) do update set "displayName" = excluded."displayName"`,
    [userId, email, name],
  );
  const memberId = randomUUID();
  await pg.query(
    `insert into family_members (id, "familyId", "userId", "internalRole", "displayRole", status)
     values ($1, $2, $3, $4, 'MEMBER', 'ACTIVE')`,
    [memberId, familyId, userId, internalRole],
  );
  const membership = { userId, familyId, memberId, internalRole, grants: {}, membershipActive: true };
  return {
    client,
    name,
    access: {
      status: "authorized",
      user: { id: userId, email },
      familyId,
      memberId,
      internalRole,
      displayRole: "MEMBER",
      membership,
    },
  };
}

async function as<T>(who: Person, action: () => Promise<T>): Promise<T> {
  current.access = who.access;
  return action();
}

function ok<T>(result: { ok: true; data: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result.data;
}

async function listen(who: Person, topic: string) {
  const events: { event: string; payload: { event: string; stateVersion: number } }[] = [];
  const statuses: string[] = [];
  await who.client.realtime.setAuth((await who.client.auth.getSession()).data.session!.access_token);
  const channel = who.client.channel(topic, { config: { private: true } });
  channels.push(channel);
  channel.on("broadcast", { event: "*" }, (message) =>
    events.push(message as unknown as (typeof events)[number]),
  );
  await new Promise<void>((resolve) => {
    const cap = setTimeout(resolve, 12_000);
    channel.subscribe((status) => {
      statuses.push(status);
      const done = () => {
        clearTimeout(cap);
        resolve();
      };
      if (status === "SUBSCRIBED") setTimeout(done, 1_000);
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") done();
    });
  });
  return { events, statuses };
}

async function waitFor(check: () => boolean, ms = 10_000) {
  const until = Date.now() + ms;
  while (!check() && Date.now() < until) await delay(200);
  return check();
}

describe.skipIf(!hasEnv)("Famora Play live game", () => {
  let familyA: string;
  let familyB: string;
  let host: Person;
  let alice: Person;
  let bob: Person;
  let outsider: Person;

  beforeAll(async () => {
    await pg.connect();
    familyA = await createFamily(`Play-A-${Date.now()}`);
    familyB = await createFamily(`Play-B-${Date.now()}`);
    host = await person(familyA, "Hosting Parent");
    alice = await person(familyA, "Alice Player");
    // The Hidden Admin plays as an ordinary member.
    bob = await person(familyA, "Bob Player", "HIDDEN_ADMIN");
    outsider = await person(familyB, "Eve Elsewhere");
  });

  afterAll(async () => {
    for (const channel of channels) await channel.unsubscribe().catch(() => {});
    for (const uid of createdUserIds) await admin.auth.admin.deleteUser(uid).catch(() => {});
    for (const fid of createdFamilyIds)
      await pg.query(`delete from families where id = $1`, [fid]).catch(() => {});
    if (createdUserIds.length)
      await pg.query("delete from users where id = any($1::uuid[])", [createdUserIds]).catch(() => {});
    await pg.end();
  });

  it("plays a complete, secure game end to end", { timeout: 180_000 }, async () => {
    // 1. Create and publish a quiz with two question types.
    const quiz = ok(
      await as(host, () =>
        saveQuiz(
          null,
          {
            title: "Integration Family Quiz",
            category: "GENERAL_KNOWLEDGE",
            language: "fr",
            questions: [
              {
                type: "SINGLE_CHOICE",
                prompt: "Which planet has the most moons?",
                explanation: "Saturn leads.",
                timeLimitSeconds: 30,
                points: 1000,
                options: [
                  { text: "Jupiter", isCorrect: false },
                  { text: "Saturn", isCorrect: true },
                ],
              },
              {
                type: "MULTIPLE_SELECT",
                prompt: "Which are fruits?",
                timeLimitSeconds: 30,
                points: 1000,
                options: [
                  { text: "Apple", isCorrect: true },
                  { text: "Carrot", isCorrect: false },
                  { text: "Mango", isCorrect: true },
                ],
              },
            ],
          },
          "publish",
        ),
      ),
    );
    expect(quiz.status).toBe("PUBLISHED");

    // 2. Host a session: code + lobby; language defaults to the quiz's.
    const created = ok(await as(host, () => createGameSession({ quizId: quiz.id })));
    expect(created.code).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);
    const topic = `quiz:${created.sessionId}`;
    const hostFeed = await listen(host, topic);
    expect(hostFeed.statuses).toContain("SUBSCRIBED");

    // 3. Another family cannot join or listen, even with the right code.
    const crossJoin = await as(outsider, () => joinGameSession({ code: created.code }));
    expect(crossJoin.ok).toBe(false);
    const outsiderFeed = await listen(outsider, topic);

    // 4. Family members join; the lobby updates in realtime.
    ok(await as(alice, () => joinGameSession({ code: created.code.toLowerCase() })));
    expect(await waitFor(() => hostFeed.events.some((e) => e.event === "PARTICIPANT_JOINED"))).toBe(true);
    ok(await as(bob, () => joinGameSession({ code: created.code })));
    const again = ok(await as(alice, () => joinGameSession({ code: created.code })));
    expect(again.reconnected).toBe(true); // no duplicate participant
    const { rows: count } = await pg.query(`select count(*)::int n from quiz_participants where "sessionId" = $1`, [created.sessionId]);
    expect(count[0].n).toBe(2);
    const aliceFeed = await listen(alice, topic);
    expect(aliceFeed.statuses).toContain("SUBSCRIBED");

    // 5. Host settings: randomized names + re-roll, then lock on start.
    let hostView = ok(await as(host, () => updateGameSettings({ sessionId: created.sessionId, settings: { nameMode: "RANDOM" } }))) as HostView;
    expect(hostView.settings.language).toBe("fr");
    const firstNames = hostView.players.map((p) => p.name);
    hostView = ok(await as(host, () => rerollGameNamesAction({ sessionId: created.sessionId }))) as HostView;
    expect(hostView.players.map((p) => p.name)).not.toEqual(firstNames);
    const aliceLobby = ok(await as(alice, () => getSessionView(created.sessionId))) as ParticipantView;
    expect(JSON.stringify(aliceLobby)).not.toMatch(/Alice Player|Bob Player|HIDDEN_ADMIN|internalRole/);

    // 6. Start; both see the same question; no answer key leaks.
    hostView = ok(await as(host, () => hostGameAction({ sessionId: created.sessionId, action: "START", expectedVersion: hostView.stateVersion }))) as HostView;
    expect(hostView.state).toBe("QUESTION_ACTIVE");
    expect(await waitFor(() => aliceFeed.events.some((e) => e.event === "GAME_STARTED"))).toBe(true);
    expect((await as(host, () => rerollGameNamesAction({ sessionId: created.sessionId }))).ok).toBe(false);

    const aliceQ1 = ok(await as(alice, () => syncGameSession({ sessionId: created.sessionId }))) as ParticipantView;
    const bobQ1 = ok(await as(bob, () => syncGameSession({ sessionId: created.sessionId }))) as ParticipantView;
    expect(aliceQ1.question?.sessionQuestionId).toBe(bobQ1.question?.sessionQuestionId);
    expect(JSON.stringify(aliceQ1)).not.toMatch(/isCorrect|correctOptionIds|Saturn leads/);
    const saturn = aliceQ1.question!.options.find((o) => o.text === "Saturn")!.id;
    const jupiter = aliceQ1.question!.options.find((o) => o.text === "Jupiter")!.id;

    // 7. Answers: server scoring, duplicates rejected, auto reveal when all answered.
    ok(await as(alice, () => submitGameAnswer({ sessionId: created.sessionId, sessionQuestionId: aliceQ1.question!.sessionQuestionId, optionIds: [saturn], points: 99999 })));
    const dup = await as(alice, () => submitGameAnswer({ sessionId: created.sessionId, sessionQuestionId: aliceQ1.question!.sessionQuestionId, optionIds: [jupiter] }));
    expect(dup).toEqual({ ok: false, error: "You already answered this question." });
    expect(await waitFor(() => hostFeed.events.some((e) => e.event === "ANSWER_RECEIVED"))).toBe(true);
    ok(await as(bob, () => submitGameAnswer({ sessionId: created.sessionId, sessionQuestionId: bobQ1.question!.sessionQuestionId, optionIds: [jupiter] })));

    const aliceReveal = ok(await as(alice, () => getSessionView(created.sessionId))) as ParticipantView;
    expect(aliceReveal.state).toBe("ANSWER_REVEAL");
    expect(aliceReveal.reveal?.correctOptionIds).toEqual([saturn]);
    expect(aliceReveal.me.lastResult?.status).toBe("CORRECT");
    expect(aliceReveal.me.lastResult!.points).toBeGreaterThanOrEqual(1000);
    expect(aliceReveal.me.lastResult!.points).toBeLessThanOrEqual(1500);
    const bobReveal = ok(await as(bob, () => getSessionView(created.sessionId))) as ParticipantView;
    expect(bobReveal.me).toMatchObject({ score: 0, lastResult: { status: "INCORRECT", points: 0 } });

    // 8. Only the host controls the game.
    expect((await as(alice, () => hostGameAction({ sessionId: created.sessionId, action: "NEXT" }))).ok).toBe(false);

    // 9. Leaderboard, then question 2.
    hostView = ok(await as(host, () => hostGameAction({ sessionId: created.sessionId, action: "NEXT" }))) as HostView;
    expect(hostView.state).toBe("LEADERBOARD");
    expect(hostView.standings?.[0]).toMatchObject({ rank: 1, correctCount: 1 });
    hostView = ok(await as(host, () => hostGameAction({ sessionId: created.sessionId, action: "NEXT" }))) as HostView;
    expect(hostView.state).toBe("QUESTION_ACTIVE");
    const q2 = hostView.question!;
    expect(q2.type).toBe("MULTIPLE_SELECT");
    const fruit = q2.options.filter((o) => o.text !== "Carrot").map((o) => o.id);
    ok(await as(alice, () => submitGameAnswer({ sessionId: created.sessionId, sessionQuestionId: q2.sessionQuestionId, optionIds: fruit })));

    // 10. Server-authoritative timer: push the deadline into the past.
    await pg.query(
      `update quiz_sessions set "questionEndsAt" = now() - interval '10 seconds' where id = $1`,
      [created.sessionId],
    );
    const late = await as(bob, () => submitGameAnswer({ sessionId: created.sessionId, sessionQuestionId: q2.sessionQuestionId, optionIds: fruit }));
    expect(late).toEqual({ ok: false, error: "Time's up. Your answer arrived too late." });
    const synced = ok(await as(bob, () => syncGameSession({ sessionId: created.sessionId }))) as ParticipantView;
    expect(synced.state).toBe("ANSWER_REVEAL"); // reconciled by a client's sync
    expect(synced.me.lastResult?.status).toBe("UNANSWERED");

    // 11. Final leaderboard → completed; results persisted.
    hostView = ok(await as(host, () => hostGameAction({ sessionId: created.sessionId, action: "NEXT" }))) as HostView;
    expect(hostView.state).toBe("LEADERBOARD");
    hostView = ok(await as(host, () => hostGameAction({ sessionId: created.sessionId, action: "NEXT" }))) as HostView;
    expect(hostView.state).toBe("COMPLETED");
    expect(await waitFor(() => aliceFeed.events.some((e) => e.event === "GAME_COMPLETED"))).toBe(true);

    const results = ok(await as(bob, () => getResults(created.sessionId)));
    expect(results.questionCount).toBe(2);
    expect(results.standings[0]).toMatchObject({ rank: 1, correctCount: 2 });
    expect(results.me?.stats).toMatchObject({ correct: 0, incorrect: 1, unanswered: 1, accuracy: 0 });
    expect(JSON.stringify(results)).not.toMatch(/HIDDEN_ADMIN|internalRole/);
    const history = await as(alice, () => listRecentGames());
    expect(history.map((g) => g.sessionId)).toContain(created.sessionId);

    // 12. The other family never received a single game event.
    await delay(1000);
    expect(outsiderFeed.events).toEqual([]);
  });

  it("clears unused quiz files, and only those", { timeout: 60_000 }, async () => {
    const storage = admin.storage.from("families");
    const upload = async (familyId: string) => {
      const path = `${familyId}/quizzes/${randomUUID()}.png`;
      const { error } = await storage.upload(path, new Uint8Array([1, 2, 3]), { contentType: "image/png" });
      if (error) throw error;
      return path;
    };
    const names = async (familyId: string) =>
      ((await storage.list(`${familyId}/quizzes`)).data ?? []).map((f) => `${familyId}/quizzes/${f.name}`).sort();
    const [cover, unused, elsewhere] = [await upload(familyA), await upload(familyA), await upload(familyB)];
    try {
      await pg.query(
        `insert into quizzes (id, "familyId", title, "coverImagePath") values ($1, $2, 'Cover', $3)`,
        [randomUUID(), familyA, cover],
      );
      // Fresh files are safe by default.
      expect(await removeUnusedQuizMedia(familyA)).toBe(0);
      expect(await names(familyA)).toEqual([cover, unused].sort());
      expect(await removeUnusedQuizMedia(familyA, new Date(Date.now() + 3_600_000))).toBe(1);
      expect(await names(familyA)).toEqual([cover]);
      expect(await names(familyB)).toEqual([elsewhere]);
    } finally {
      await storage.remove([cover, unused, elsewhere]);
    }
  });

  it("replaying a quiz creates a new independent session", { timeout: 60_000 }, async () => {
    const { rows } = await pg.query(`select id from quizzes where "familyId" = $1 limit 1`, [familyA]);
    const a = ok(await as(host, () => createGameSession({ quizId: rows[0].id })));
    const b = ok(await as(host, () => createGameSession({ quizId: rows[0].id })));
    expect(a.sessionId).not.toBe(b.sessionId);
    expect(a.code).not.toBe(b.code);
    const cancelled = ok(await as(host, () => hostGameAction({ sessionId: a.sessionId, action: "CANCEL" }))) as SessionView;
    expect(cancelled.state).toBe("CANCELLED");
  });
});
