import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const joinGameSession = vi.fn();
const checkGameCode = vi.fn();
const getMyAvatar = vi.fn();
const replace = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/server/actions/game-session", () => ({
  joinGameSession: (...args: unknown[]) => joinGameSession(...args),
  checkGameCode: (...args: unknown[]) => checkGameCode(...args),
  getMyAvatar: (...args: unknown[]) => getMyAvatar(...args),
}));

import { JoinForm } from "@/components/games/live/join-form";
import { DEFAULT_AVATAR, isValidAvatar } from "@/lib/games/avatar";

const boxes = () => screen.getAllByRole("textbox") as HTMLInputElement[];
const typed = () => boxes().map((b) => b.value).join("");
const game = (patch: Record<string, unknown> = {}) => ({
  sessionId: "s-1",
  quizTitle: "Space quiz",
  hostName: "Mom",
  nameMode: "FAMILY",
  avatarsEnabled: true,
  savedAvatarAllowed: true,
  playerCount: 2,
  maxPlayers: 8,
  ...patch,
});
/** Waits until a button is ready (the code check has finished), then clicks it. */
async function press(name: string | RegExp) {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
const open = (patch: Record<string, unknown> = {}) => ({ ok: true, data: { status: "open", game: game(patch) } });

beforeEach(() => {
  joinGameSession.mockReset();
  checkGameCode.mockReset();
  getMyAvatar.mockReset().mockResolvedValue({ ok: true, data: { avatar: null } });
  replace.mockReset();
});

describe("JoinForm", () => {
  it("cleans a pasted code, fills every box and checks it", async () => {
    checkGameCode.mockResolvedValue(open({ avatarsEnabled: false, nameMode: "RANDOM" }));
    joinGameSession.mockResolvedValue({ ok: true, data: { sessionId: "s-1", role: "PARTICIPANT", reconnected: false } });
    render(<JoinForm />);
    fireEvent.paste(boxes()[0], { clipboardData: { getData: () => " 7kq-9mp " } });
    expect(typed()).toBe("7KQ9MP");
    await waitFor(() => expect(checkGameCode).toHaveBeenCalledWith({ code: "7KQ9MP" }));
    // No characters and random names in this game: nothing to choose.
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

  it("sends the host back to the host screen and shows unknown codes", async () => {
    checkGameCode
      .mockResolvedValueOnce({ ok: true, data: { status: "not_found", game: null } })
      .mockResolvedValueOnce({ ok: true, data: { status: "host", game: game() } });
    joinGameSession.mockResolvedValue({ ok: true, data: { sessionId: "s-2", role: "HOST", reconnected: true } });
    render(<JoinForm initialCode="ABCDEF" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No open game uses that code");
    fireEvent.click(await screen.findByRole("button", { name: /join game/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/games/host/s-2"));
  });

  it("builds a character, then joins with it and saves it", async () => {
    checkGameCode.mockResolvedValue(open());
    joinGameSession.mockResolvedValue({ ok: true, data: { sessionId: "s-1", role: "PARTICIPANT", reconnected: false } });
    render(<JoinForm initialCode="7KQ9MP" />);
    expect(await screen.findByRole("heading", { name: "Create your character" })).toBeInTheDocument();
    expect(screen.getByText("2 / 8 players")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Accessories" }));
    fireEvent.click(screen.getByRole("button", { name: /Glasses/ }));
    await press("Save & join");
    await waitFor(() => expect(joinGameSession).toHaveBeenCalled());
    const sent = joinGameSession.mock.calls[0][0];
    expect(sent).toMatchObject({ code: "7KQ9MP", saveAvatar: true, avatar: { accessory: "glasses" } });
    expect(isValidAvatar(sent.avatar)).toBe(true);
  });

  it("offers the saved character in family-name games", async () => {
    const saved = { ...DEFAULT_AVATAR, hair: "afro" };
    checkGameCode.mockResolvedValue(open());
    getMyAvatar.mockResolvedValue({ ok: true, data: { avatar: saved } });
    joinGameSession.mockResolvedValue({ ok: true, data: { sessionId: "s-1", role: "PARTICIPANT", reconnected: false } });
    render(<JoinForm initialCode="7KQ9MP" />);
    await press("Use my avatar");
    await waitFor(() =>
      expect(joinGameSession).toHaveBeenCalledWith({ code: "7KQ9MP", avatar: saved, saveAvatar: false }),
    );
  });

  it("lets me choose a name, and keeps my choices when it is taken", async () => {
    checkGameCode.mockResolvedValue(open());
    joinGameSession.mockResolvedValue({ ok: false, error: "Someone already uses that name. Choose another one." });
    render(<JoinForm initialCode="7KQ9MP" />);
    const field = await screen.findByLabelText("Your name in this game");
    expect(field).toHaveAccessibleDescription(/The host can always see who you are/);
    fireEvent.change(field, { target: { value: "Captain" } });
    await press("Save & join");
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone already uses that name.");
    expect(joinGameSession.mock.calls[0][0]).toMatchObject({ code: "7KQ9MP", name: "Captain" });
    expect(screen.getByLabelText("Your name in this game")).toHaveValue("Captain");
  });

  it("asks for a name even without characters, but not with random names", async () => {
    checkGameCode.mockResolvedValue(open({ avatarsEnabled: false }));
    joinGameSession.mockResolvedValue({ ok: true, data: { sessionId: "s-1", role: "PARTICIPANT", reconnected: false } });
    const { unmount } = render(<JoinForm initialCode="7KQ9MP" />);
    expect(await screen.findByRole("heading", { name: "Choose your name" })).toBeInTheDocument();
    await press("Join game");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/games/play/s-1"));
    unmount();
    checkGameCode.mockResolvedValue(open({ nameMode: "RANDOM" }));
    render(<JoinForm initialCode="7KQ9MP" />);
    expect(await screen.findByRole("heading", { name: "Create your character" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Your name in this game")).not.toBeInTheDocument();
  });

  it("explains a block without saying anything about the game", async () => {
    checkGameCode.mockResolvedValue({ ok: true, data: { status: "blocked", game: null } });
    render(<JoinForm initialCode="7KQ9MP" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("This host has blocked you from their games.");
    expect(joinGameSession).not.toHaveBeenCalled();
  });

  it("never loads or saves the saved character in random-name games", async () => {
    checkGameCode.mockResolvedValue(open({ nameMode: "RANDOM", savedAvatarAllowed: false }));
    render(<JoinForm initialCode="7KQ9MP" />);
    expect(await screen.findByRole("heading", { name: "Create your character" })).toBeInTheDocument();
    expect(getMyAvatar).not.toHaveBeenCalled();
    expect(screen.queryByText("Save as my avatar for future games")).not.toBeInTheDocument();
    expect(screen.getByText(/only used here and isn't saved/)).toBeInTheDocument();
  });

  it("shows the locked screen, with nothing about the game", async () => {
    checkGameCode.mockResolvedValue({ ok: true, data: { status: "locked", game: null } });
    render(<JoinForm initialCode="7KQ9MP" />);
    expect(await screen.findByRole("heading", { name: "This lobby is locked" })).toBeInTheDocument();
    expect(screen.getByText("Sorry, this game is no longer accepting players.")).toBeInTheDocument();
    expect(joinGameSession).not.toHaveBeenCalled();
  });

  it("shows the locked screen when the host locks while I'm choosing", async () => {
    checkGameCode.mockResolvedValue(open());
    joinGameSession.mockResolvedValue({
      ok: false,
      error: "Sorry, this game is no longer accepting players.",
      reason: "LOCKED",
    });
    render(<JoinForm initialCode="7KQ9MP" />);
    await press("Save & join");
    expect(await screen.findByRole("heading", { name: "This lobby is locked" })).toBeInTheDocument();
  });
});
