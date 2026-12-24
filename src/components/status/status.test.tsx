import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setMyStatus = vi.hoisted(() => vi.fn());
vi.mock("@/server/actions/status", () => ({ setMyStatus }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/" }));

import { STATUS_CHANGE_EVENT } from "@/components/core/realtime-sync";
import { MyStatusCard } from "@/components/status/status-dialog";
import { MemberStatus, MemberStatusText } from "@/components/status/status-dot";
import { StatusProvider } from "@/components/status/status-provider";
import type { StatusSnapshot } from "@/lib/status/status";

const snapshot = (patch: Partial<StatusSnapshot["me"]> = {}, members: StatusSnapshot["members"] = {}): StatusSnapshot => ({
  me: { mode: "AUTOMATIC", emoji: null, message: null, clearsAt: null, state: "ONLINE", shared: true, ...patch },
  members,
});
const busy = { ana: { state: "BUSY" as const, emoji: "🎧", message: "Studying" } };
const fetcher = vi.fn();
const answer = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const sent = (call = -1) => JSON.parse(fetcher.mock.calls.at(call)![1].body);
const show = (state: "visible" | "hidden") => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  localStorage.clear();
  fetcher.mockReset().mockImplementation(async () => answer(snapshot({}, busy)));
  vi.stubGlobal("fetch", fetcher);
  setMyStatus.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a member's status", () => {
  it("is a named drawing and full text, and offline for anyone the server left out", () => {
    render(
      <StatusProvider initial={snapshot({}, busy)}>
        <MemberStatus memberId="ana">A</MemberStatus>
        <p><MemberStatusText memberId="ana" /></p>
        <MemberStatus memberId="ben">B</MemberStatus>
      </StatusProvider>,
    );
    expect(screen.getByRole("img", { name: "Busy" })).toBeInTheDocument();
    expect(screen.getByText("Busy · 🎧 Studying")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Offline" })).toBeInTheDocument();
  });

  it("shows nothing at all while the server has not answered", () => {
    fetcher.mockRejectedValue(new Error("down"));
    render(
      <StatusProvider initial={null}>
        <MemberStatus memberId="ana">A</MemberStatus>
        <MemberStatusText memberId="ana" fallback="Private conversation" />
      </StatusProvider>,
    );
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("Private conversation")).toBeInTheDocument();
  });
});

describe("telling the server this browser is here", () => {
  const start = () => {
    vi.useFakeTimers();
    render(<StatusProvider initial={null}>x</StatusProvider>);
  };
  it("beats every minute, says when Famora is out of sight and slows down there", async () => {
    start();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(sent()).toMatchObject({ foreground: true });
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(sent().install).toBe(sent(0).install);
    expect(Math.round(sent().idle)).toBe(60);
    act(() => show("hidden"));
    expect(sent()).toMatchObject({ foreground: false });
    await act(() => vi.advanceTimersByTimeAsync(119_000));
    expect(fetcher).toHaveBeenCalledTimes(3);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("keeps quiet when another Famora tab took over", async () => {
    start();
    await act(() => vi.advanceTimersByTimeAsync(1));
    localStorage.setItem("famora.front", "another tab");
    act(() => show("hidden"));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("asks again soon after a signal, and at once after a long pause", async () => {
    start();
    await act(() => vi.advanceTimersByTimeAsync(1));
    act(() => void window.dispatchEvent(new Event(STATUS_CHANGE_EVENT)));
    await act(() => vi.advanceTimersByTimeAsync(1600));
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));
    const before = fetcher.mock.calls.length;
    expect(sent().idle).toBeGreaterThan(600);
    act(() => void window.dispatchEvent(new Event("pointerdown")));
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetcher).toHaveBeenCalledTimes(before + 1);
    expect(sent().idle).toBeLessThan(1);
  });
});

describe("choosing a status", () => {
  const open = (me = {}) => {
    fetcher.mockImplementation(() => new Promise(() => {}));
    render(<StatusProvider initial={snapshot(me)}><MyStatusCard /></StatusProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    return within(screen.getByRole("dialog"));
  };
  it("saves the choice and shows it at once", async () => {
    setMyStatus.mockResolvedValue({ ok: true, data: snapshot({ mode: "DND", state: "DND", message: "Exam" }) });
    const dialog = open();
    expect(dialog.queryByRole("button", { name: "Clear status" })).toBeNull();
    fireEvent.click(dialog.getByRole("radio", { name: /Do not disturb/ }));
    fireEvent.change(dialog.getByLabelText(/Message/), { target: { value: "Exam" } });
    fireEvent.change(dialog.getByLabelText("Clear it"), { target: { value: "1h" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save status" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setMyStatus).toHaveBeenCalledWith(expect.objectContaining({ mode: "DND", message: "Exam", emoji: null, clear: "1h" }));
    expect(screen.getByText("Do not disturb · Exam")).toBeInTheDocument();
  });

  it("keeps the time that was set, and can clear everything", async () => {
    setMyStatus.mockResolvedValue({ ok: true, data: snapshot() });
    const dialog = open({ mode: "BUSY", state: "BUSY", clearsAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(dialog.getByLabelText("Clear it")).toHaveValue("keep");
    fireEvent.click(dialog.getByRole("button", { name: "Clear status" }));
    await waitFor(() => expect(setMyStatus).toHaveBeenCalledWith(expect.objectContaining({ mode: "AUTOMATIC", emoji: null, message: null })));
  });

  it("stays open with what was typed when saving fails", async () => {
    setMyStatus.mockRejectedValue(new Error("down"));
    const dialog = open();
    fireEvent.change(dialog.getByLabelText(/Message/), { target: { value: "Exam" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save status" }));
    await waitFor(() => expect(dialog.getByRole("button", { name: "Save status" })).toBeEnabled());
    expect(dialog.getByLabelText(/Message/)).toHaveValue("Exam");
  });

  it("says so when others cannot see it", () => {
    expect(open({ shared: false }).getByText(/Only you can see this status/)).toBeInTheDocument();
    cleanup();
    expect(open({ shared: false, hiddenAdmins: true }).getByText(/Only Hidden Admins can see this status/)).toBeInTheDocument();
  });
});
