import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MessageComposer } from "@/components/chat/message-composer";
import { draftKey, DRAFT_SAVE_INTERVAL_MS } from "@/components/chat/use-draft";

// Server actions can't load in the browser environment.
vi.mock("@/server/actions/attachments", () => ({
  createChatUpload: vi.fn(),
  cancelUploadStaging: vi.fn(),
}));

/** Behaves like Chrome's recognizer: stop() and abort() both end it, a moment later. */
class FakeRecognition {
  static instances: FakeRecognition[] = [];
  continuous = false;
  interimResults = false;
  lang = "";
  listening = false;
  onresult: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;

  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {
    this.listening = true;
  }
  stop() {
    queueMicrotask(() => this.end());
  }
  abort() {
    this.stop();
  }
  end() {
    if (!this.listening) return;
    this.listening = false;
    this.onend?.();
  }
  say(text: string, isFinal = true) {
    this.onresult?.({
      resultIndex: 0,
      results: [{ isFinal, 0: { transcript: text } }],
    });
  }
}

const microphoneOpen = () => FakeRecognition.instances.some((r) => r.listening);
const latest = () => FakeRecognition.instances.at(-1)!;
const textbox = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

async function renderComposer(onSend = vi.fn(async () => {})) {
  const view = render(
    <MessageComposer replyingTo={null} onCancelReply={() => {}} onSend={onSend} />,
  );
  // Feature detection runs in a microtask.
  await act(async () => {});
  return { ...view, onSend };
}

beforeEach(() => {
  FakeRecognition.instances = [];
  window.localStorage.clear();
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("dictation", () => {
  it("releases the microphone on Stop and takes no more text", async () => {
    await renderComposer();
    await click("Start voice input");
    act(() => latest().say("hello family"));

    await click("Stop voice input");

    expect(microphoneOpen()).toBe(false);
    expect(screen.getByRole("button", { name: "Start voice input" })).toBeTruthy();
    act(() => latest().say("said after stop"));
    expect(textbox().value).toBe("hello family");
    expect(textbox().disabled).toBe(false);
  });

  it("does not bring sent text back, so it cannot be sent again", async () => {
    const { onSend } = await renderComposer();
    await click("Start voice input");
    act(() => latest().say("dinner at six"));

    await click("Send message");
    act(() => latest().say("late result"));

    expect(onSend).toHaveBeenCalledTimes(1);
    expect(microphoneOpen()).toBe(false);
    expect(textbox().value).toBe("");
    expect(screen.queryByRole("button", { name: "Send message" })).toBeNull();
  });

  it("restarts once when the browser ends it by itself, then gives up", async () => {
    await renderComposer();
    await click("Start voice input");

    act(() => latest().end());
    expect(microphoneOpen()).toBe(true);
    act(() => latest().end());
    expect(microphoneOpen()).toBe(false);
  });

  it("releases the microphone when the composer goes away", async () => {
    const { unmount } = await renderComposer();
    await click("Start voice input");

    await act(async () => unmount());

    expect(microphoneOpen()).toBe(false);
  });
});

describe("sending", () => {
  it("sends once however many times Send and Enter fire before it lands", async () => {
    let finish = () => {};
    const onSend = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    await renderComposer(onSend);
    fireEvent.change(textbox(), { target: { value: "once" } });

    await act(async () => {
      fireEvent.keyDown(textbox(), { key: "Enter" });
      fireEvent.keyDown(textbox(), { key: "Enter" });
    });
    expect(onSend).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(textbox().value).toBe("");
  });
});

describe("drafts", () => {
  const family = draftKey("me", "family");
  const stored = (key = family) => window.localStorage.getItem(key);
  const type = (value: string) =>
    fireEvent.change(textbox(), { target: { value } });

  async function renderDraft(key = family, onSend = vi.fn(async () => {})) {
    const view = render(
      <MessageComposer
        draftStorageKey={key}
        replyingTo={null}
        onCancelReply={() => {}}
        onSend={onSend}
      />,
    );
    await act(async () => {});
    return view;
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves every 12 seconds", async () => {
    vi.useFakeTimers();
    await renderDraft();
    type("see you");
    expect(stored()).toBeNull();
    act(() => vi.advanceTimersByTime(DRAFT_SAVE_INTERVAL_MS));
    expect(stored()).toBe("see you");
    type("see you soon");
    act(() => vi.advanceTimersByTime(DRAFT_SAVE_INTERVAL_MS));
    expect(stored()).toBe("see you soon");
  });

  it("saves on leaving the chat and brings it back, one per conversation and account", async () => {
    const first = await renderDraft();
    type("for the family");
    first.unmount();
    expect(stored()).toBe("for the family");

    for (const other of [draftKey("me", "dm-1"), draftKey("you", "family")]) {
      const view = await renderDraft(other);
      expect(textbox().value).toBe("");
      view.unmount();
    }
    expect(stored()).toBe("for the family");

    render(
      <React.StrictMode>
        <MessageComposer draftStorageKey={family} replyingTo={null} onCancelReply={() => {}} onSend={async () => {}} />
      </React.StrictMode>,
    );
    await act(async () => {});
    expect(textbox().value).toBe("for the family");
    expect(stored()).toBe("for the family");
  });

  it("saves when the page is closed or hidden", async () => {
    await renderDraft();
    type("closing the tab");
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(stored()).toBe("closing the tab");

    type("switching apps");
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(stored()).toBe("switching apps");
    vi.restoreAllMocks();
  });

  it("clears when the text is emptied", async () => {
    window.localStorage.setItem(family, "old");
    await renderDraft();
    type("");
    expect(stored()).toBeNull();
  });

  it("clears once sent", async () => {
    window.localStorage.setItem(family, "on my way");
    const view = await renderDraft();
    await click("Send message");
    expect(textbox().value).toBe("");
    expect(stored()).toBeNull();
    view.unmount();
    expect(stored()).toBeNull();
  });

  it("leaves nothing behind when sent before the next save", async () => {
    window.localStorage.setItem(family, "see");
    const view = await renderDraft();
    type("see you");
    await click("Send message");
    view.unmount();
    expect(stored()).toBeNull();
  });

  it("clears when the send lands after leaving the chat", async () => {
    let finish = () => {};
    const view = await renderDraft(
      family,
      vi.fn(() => new Promise<void>((resolve) => (finish = resolve))),
    );
    type("slow network");
    await click("Send message");
    view.unmount();
    expect(stored()).toBe("slow network");
    await act(async () => finish());
    expect(stored()).toBeNull();
  });

  it("keeps the text when sending fails", async () => {
    const view = await renderDraft(family, vi.fn(async () => Promise.reject(new Error("no"))));
    type("try again");
    await click("Send message");
    view.unmount();
    expect(stored()).toBe("try again");
  });

  it("keeps dictated text", async () => {
    const view = await renderDraft();
    await click("Start voice input");
    act(() => latest().say("spoken words"));
    view.unmount();
    expect(stored()).toBe("spoken words");
  });
});
