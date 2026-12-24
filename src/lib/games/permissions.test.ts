import { describe, expect, it } from "vitest";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_GROUPS, PERMISSIONS } from "@/lib/authorization/permissions";
import { FEATURE_KEYS_LIST, NOTIFICATION_CATEGORIES, NOTIFICATION_TYPES } from "@/lib/realtime/registry";
import { ACTIVITY_TYPES, QUIZ_EVENTS, REALTIME_CHANNELS } from "@/lib/realtime/channels";
import { readFileSync } from "node:fs";
import path from "node:path";

const games = ["games.read", "games.create", "games.play", "games.host", "games.moderate"] as const;

describe("Famora Play registration", () => {
  it("registers games permissions in their own group", () => {
    for (const key of games) expect(PERMISSIONS).toHaveProperty(key);
    expect(PERMISSION_GROUPS.Games).toEqual(games);
  });

  it("grants members play/host/create and reserves moderation", () => {
    const member = DEFAULT_ROLE_PERMISSIONS.MEMBER;
    expect(member).toEqual(expect.arrayContaining(["games.read", "games.create", "games.play", "games.host"]));
    expect(member).not.toContain("games.moderate");
    expect(DEFAULT_ROLE_PERMISSIONS.CO_FAMILY_CHIEF).toEqual(expect.arrayContaining([...games]));
    expect(DEFAULT_ROLE_PERMISSIONS.FAMILY_CHIEF).toEqual(expect.arrayContaining([...games]));
    expect(DEFAULT_ROLE_PERMISSIONS.HIDDEN_ADMIN).toEqual(expect.arrayContaining([...games]));
  });

  it("registers the feature flag, notifications, activity and realtime topic", () => {
    expect(FEATURE_KEYS_LIST).toEqual(expect.arrayContaining(["games", "games.quizora", "games.chess", "games.uno"]));
    expect(NOTIFICATION_CATEGORIES.Games).toEqual([
      NOTIFICATION_TYPES.GAME_SESSION_INVITATION,
      NOTIFICATION_TYPES.GAME_SESSION_STARTED,
      NOTIFICATION_TYPES.GAME_YOUR_TURN,
      NOTIFICATION_TYPES.GAME_RESULTS_READY,
    ]);
    expect(ACTIVITY_TYPES.QUIZ_CREATED).toBe("QUIZ_CREATED");
    expect(REALTIME_CHANNELS.quizSession("abc")).toBe("quiz:abc");
    expect(QUIZ_EVENTS.ANSWER_RECEIVED).toBe("ANSWER_RECEIVED");
  });

  it("keeps the SQL permission seed in sync with the TypeScript registry", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261218120100_famora_play_rls.sql"),
      "utf8",
    );
    for (const key of games) expect(sql).toContain(`'${key}'`);
    // Members must not receive moderation in SQL either.
    const memberRow = sql.match(/\('MEMBER'::internal_role,\s*array\[([^\]]*)\]/)?.[1] ?? "";
    expect(memberRow).not.toContain("games.moderate");
    // Clients can never publish on quiz topics.
    expect(sql).not.toMatch(/on realtime\.messages for insert[\s\S]*quiz:/i);
  });
});
