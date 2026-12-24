import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  signal: () => {},
  toast: Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() }),
  push: vi.fn(),
  save: vi.fn(),
  mute: vi.fn(),
  forget: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push, refresh: vi.fn() }) }));
vi.mock("@/server/actions/notifications", () => ({ saveNotificationSettings: m.save, setConversationMute: m.mute, forgetMyDevice: m.forget }));
vi.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => {
    const channel = { on: (_t: string, _f: object, run: () => void) => ((m.signal = run), channel), subscribe: () => channel };
    return { channel: () => channel, removeChannel: vi.fn(), realtime: { setAuth: vi.fn() }, auth: { getSession: async () => ({ data: { session: null } }) } };
  },
}));

import { NotificationBell, NotificationProvider, useNotifications } from "@/components/notifications/notification-provider";
import { NotificationSettingsForm } from "@/components/notifications/notification-settings";
import { DEFAULT_QUIET, type NotificationItem, type NotificationSettings } from "@/lib/notifications/settings";

const item = (id: string, patch: Partial<NotificationItem & { banner: boolean }> = {}) => ({
  id, type: "NEW_DM", title: `From ${id}`, body: "Hello", link: `/dms?conversation=c-${id}`, createdAt: "2026-12-24T12:00:00Z",
  readAt: null, count: 1, conversationId: `c-${id}`, banner: true, ...patch,
});
const posts: unknown[] = [];
let answer: ReturnType<typeof item>[] = [];
beforeEach(() => {
  posts.length = 0;
  answer = [];
  vi.clearAllMocks();
  m.save.mockResolvedValue({ ok: true });
  m.forget.mockResolvedValue({ ok: true });
  m.mute.mockResolvedValue({ ok: true, data: { muted: false, until: null } });
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.body) posts.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ unread: answer.length, latest: answer }), { headers: { "content-type": "application/json" } });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const signal = async () => {
  m.signal();
  await wait(260);
};
const Probe = () => {
  const { view } = useNotifications();
  return <button onClick={() => void view("c-a")}>Open conversation</button>;
};
const app = (
  <NotificationProvider userId="u1" initialUnread={1}>
    <NotificationBell />
    <Probe />
  </NotificationProvider>
);

describe("notifications in the app", () => {
  it("keeps the badge live and shows a banner only for what is new", async () => {
    answer = [item("old")];
    render(app);
    expect(screen.getByRole("link", { name: "Notifications, 1 unread" })).toBeDefined();
    await wait(260);
    expect(m.toast).not.toHaveBeenCalled();
    answer = [item("quiet", { banner: false }), item("new"), item("old")];
    await signal();
    expect(screen.getByRole("link", { name: "Notifications, 3 unread" })).toBeDefined();
    expect(m.toast).toHaveBeenCalledTimes(1);
    const [title, options] = m.toast.mock.calls[0];
    expect(title).toBe("From new");
    options.action.onClick();
    expect(m.push).toHaveBeenCalledWith("/dms?conversation=c-new");
    expect(posts).toContainEqual({ id: "new" });
  });

  it("reads the open conversation at once, without a banner", async () => {
    render(app);
    await wait(260);
    fireEvent.click(screen.getByText("Open conversation"));
    expect(posts).toEqual([{ conversationId: "c-a" }]);
    answer = [item("a")];
    await signal();
    expect(m.toast).not.toHaveBeenCalled();
    expect(posts).toHaveLength(2);
  });
});

describe("notification settings", () => {
  const settings: NotificationSettings = {
    chat: "mentions",
    categories: { dms: true, reactions: true, events: true, tasks: true, announcements: true, polls: true, shared: true, files: true, games: true },
    push: { available: false, enabled: true, chat: "mentions", categories: { dms: true, reactions: true, events: true, tasks: true, announcements: true, polls: true, shared: true, files: true, games: true }, lockScreen: "sender" },
    devices: [],
    quiet: DEFAULT_QUIET,
    muted: [{ id: "c1", name: "Ana", until: null }],
  };
  it("saves each change by itself, and security alerts stay on", async () => {
    render(<NotificationSettingsForm initial={settings} />);
    expect((screen.getByRole("switch", { name: /Security alerts/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("switch", { name: "Polls" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "all" } });
    await waitFor(() => expect(m.save.mock.calls).toEqual([[{ category: "polls", enabled: false }], [{ chat: "all" }]]));
    fireEvent.click(screen.getByRole("button", { name: "Unmute Ana" }));
    await waitFor(() => expect(m.mute).toHaveBeenCalledWith("c1", null));
    expect(screen.getByText("No conversation is muted.")).toBeDefined();
  });
  it("has the phones' own choices once the server can reach them, and lists devices", async () => {
    const { rerender } = render(<NotificationSettingsForm initial={settings} />);
    expect(screen.queryByText("What reaches my phones")).toBeNull();
    const phone = { id: "d1", installId: "i1", name: "Google Pixel 7", lastSeen: "2026-12-24T12:00:00Z", push: true };
    rerender(<NotificationSettingsForm key="2" initial={{ ...settings, push: { ...settings.push, available: true }, devices: [phone] }} />);
    fireEvent.click(screen.getAllByRole("switch", { name: "Polls" })[1]);
    fireEvent.change(screen.getByLabelText("On the lock screen"), { target: { value: "none" } });
    await waitFor(() =>
      expect(m.save.mock.calls).toEqual([[{ category: "polls", enabled: false, channel: "PUSH" }], [{ lockScreen: "none" }]]),
    );
    fireEvent.click(screen.getByRole("switch", { name: /Allow notifications on my phones/ }));
    expect(screen.getAllByRole("switch", { name: "Polls" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove Google Pixel 7" }));
    await waitFor(() => expect(m.forget).toHaveBeenCalledWith("d1"));
    expect(screen.queryByText("Google Pixel 7")).toBeNull();
  });
  it("shows the times only when quiet hours are on, and goes back when saving fails", async () => {
    render(<NotificationSettingsForm initial={settings} />);
    expect(screen.queryByLabelText("From")).toBeNull();
    m.save.mockResolvedValue({ ok: false, error: "Choose at least one day." });
    fireEvent.click(screen.getByRole("switch", { name: "Use quiet hours" }));
    expect(screen.getByLabelText("From")).toBeDefined();
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("Choose at least one day."));
    expect(screen.queryByLabelText("From")).toBeNull();
  });
});
