import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const joinGameSession = vi.fn();
const replace = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/server/actions/game-session", () => ({
  joinGameSession: (...args: unknown[]) => joinGameSession(...args),
}));

import { JoinForm } from "@/components/games/live/join-form";

const boxes = () => screen.getAllByRole("textbox") as HTMLInputElement[];
const typed = () => boxes().map((b) => b.value).join("");

beforeEach(() => {
  joinGameSession.mockReset();
  replace.mockReset();
});

describe("JoinForm", () => {
  it("cleans a pasted code, fills every box and joins", async () => {
    joinGameSession.mockResolvedValue({ ok: true, data: { sessionId: "s-1", role: "PARTICIPANT", reconnected: false } });
    render(<JoinForm />);
    fireEvent.paste(boxes()[0], { clipboardData: { getData: () => " 7kq-9mp " } });
    expect(typed()).toBe("7KQ9MP");
    await waitFor(() => expect(joinGameSession).toHaveBeenCalledWith({ code: "7KQ9MP" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/games/play/s-1"));
  });

  it("drops characters a code can never contain and supports backspace", async () => {
    const user = userEvent.setup();
    render(<JoinForm />);
    await user.click(boxes()[0]);
    await user.keyboard("a0o1b");
    expect(typed()).toBe("AB");
    await user.keyboard("{Backspace}");
    expect(typed()).toBe("A");
    expect(screen.getByRole("button", { name: /join game/i })).toBeDisabled();
  });

  it("sends the host back to the host screen and shows server errors", async () => {
    joinGameSession
      .mockResolvedValueOnce({ ok: false, error: "No open game uses that code in your family." })
      .mockResolvedValueOnce({ ok: true, data: { sessionId: "s-2", role: "HOST", reconnected: true } });
    render(<JoinForm initialCode="ABCDEF" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No open game uses that code");
    fireEvent.click(await screen.findByRole("button", { name: /join game/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/games/host/s-2"));
  });
});
