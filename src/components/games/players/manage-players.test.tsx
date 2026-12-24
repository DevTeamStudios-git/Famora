import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const listBlockedPlayers = vi.fn();
const unblockPlayer = vi.fn();
vi.mock("@/server/actions/game-players", () => ({
  listBlockedPlayers: () => listBlockedPlayers(),
  unblockPlayer: (input: unknown) => unblockPlayer(input),
}));

import { ManagePlayers } from "@/components/games/players/manage-players";

const players = [
  { id: "a", name: "Captain", realName: "Ben" },
  { id: "b", name: "Cleo", realName: "Cleo" },
];
const setup = (props: Partial<React.ComponentProps<typeof ManagePlayers>> = {}) => {
  const onRemove = vi.fn().mockResolvedValue(true);
  render(<ManagePlayers players={players} busy={false} onRemove={onRemove} {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Manage players" }));
  return onRemove;
};

beforeEach(() => {
  listBlockedPlayers.mockReset().mockResolvedValue({ ok: true, data: { items: [] } });
  unblockPlayer.mockReset().mockResolvedValue({ ok: true, data: { items: [] } });
});

describe("ManagePlayers", () => {
  it("shows real names only when the host asks", async () => {
    setup();
    expect(await screen.findByText("You haven't blocked anyone.")).toBeInTheDocument();
    expect(screen.queryByText("Ben")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show real names" }));
    expect(screen.getByText("Ben")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide real names" }));
    expect(screen.queryByText("Ben")).not.toBeInTheDocument();
  });

  it("asks before blocking, then shows the new list", async () => {
    const onRemove = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Block Captain" }));
    expect(onRemove).not.toHaveBeenCalled();
    listBlockedPlayers.mockResolvedValue({ ok: true, data: { items: [{ memberId: "m", name: "Ben" }] } });
    const question = screen.getByRole("group");
    expect(question).toHaveTextContent("Block Captain?");
    fireEvent.click(within(question).getByRole("button", { name: "Block" }));
    await waitFor(() => expect(onRemove).toHaveBeenCalledWith("a", true));
    fireEvent.click(await screen.findByRole("button", { name: "Unblock Ben" }));
    expect(unblockPlayer).toHaveBeenCalledWith({ memberId: "m" });
    expect(await screen.findByText("You haven't blocked anyone.")).toBeInTheDocument();
  });

  it("lets someone back in, and offers no way out of a finished game", async () => {
    const onRestore = vi.fn().mockResolvedValue(true);
    setup({ removed: [{ id: "c", name: "Dev" }], onRestore });
    fireEvent.click(await screen.findByRole("button", { name: "Let Dev back in" }));
    expect(onRestore).toHaveBeenCalledWith("c");
  });

  it("only blocks once the game is over", async () => {
    setup({ over: true });
    expect(await screen.findByRole("button", { name: "Block Cleo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take Cleo out" })).not.toBeInTheDocument();
  });
});
