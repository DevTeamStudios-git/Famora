import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ replace: vi.fn(), sync: vi.fn() }));
vi.mock("next/navigation", () => {
  const router = { replace: m.replace };
  return { useRouter: () => router };
});
vi.mock("@/server/actions/game-session", () => ({ syncGameSession: m.sync }));
vi.mock("@/lib/supabase/client", () => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  return {
    getSupabaseBrowserClient: () => ({
      channel: () => channel,
      removeChannel: async () => "ok",
      auth: { getSession: async () => ({ data: { session: null } }) },
    }),
  };
});

import { useGameSession } from "@/components/games/live/use-game-session";
import type { SessionView } from "@/lib/games/projections";

const view = (role: "HOST" | "PARTICIPANT", stateVersion: number) =>
  ({
    sessionId: "s1",
    role,
    stateVersion,
    timing: { serverNow: new Date().toISOString(), questionEndsAt: null, phaseEndsAt: null },
  }) as unknown as SessionView;

beforeEach(() => vi.clearAllMocks());

describe("useGameSession", () => {
  it.each([
    ["PARTICIPANT", "HOST", "/games/host/s1"],
    ["HOST", "PARTICIPANT", "/games/play/s1"],
  ] as const)("moves a %s who becomes %s to the right screen", async (from, to, url) => {
    const { result } = renderHook(() => useGameSession(view(from, 1)));
    m.sync.mockResolvedValue({ ok: true, data: view(to, 2) });
    await act(() => result.current.refresh());
    expect(m.replace).toHaveBeenCalledExactlyOnceWith(url);
    // The old screen never gets a view it can't draw.
    expect(result.current.view.role).toBe(from);
  });

  it("takes newer views of the same role and ignores older ones", async () => {
    const { result } = renderHook(() => useGameSession(view("HOST", 5)));
    m.sync.mockResolvedValue({ ok: true, data: view("HOST", 6) });
    await act(() => result.current.refresh());
    expect(result.current.view.stateVersion).toBe(6);
    m.sync.mockResolvedValue({ ok: true, data: view("PARTICIPANT", 4) });
    await act(() => result.current.refresh());
    expect(result.current.view.stateVersion).toBe(6);
    expect(m.replace).not.toHaveBeenCalled();
  });
});
