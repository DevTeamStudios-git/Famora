import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { previewView } from "@/components/games/editor/slide-preview";
import { HostStage } from "@/components/games/live/slides/host-stage";
import { PlayerStage } from "@/components/games/live/slides/player-stage";
import { VideoPlayer } from "@/components/games/live/slides/video-player";
import { blankQuiz, newQuestion, type EditorQuestion } from "@/lib/games/builder/model";
import { SLIDE_FACTS, SLIDE_TYPES, defaultContent, type SlideContent, type SlideType } from "@/lib/games/builder/slides";
import type { HostView, ParticipantView } from "@/lib/games/projections";

vi.mock("@/server/actions/games", () => ({ uploadQuizImage: vi.fn(), createVideoUpload: vi.fn(), confirmQuizVideo: vi.fn() }));

const NOW = new Date();
const clock = { now: () => NOW.getTime() };
const media = { url: null, videoUrl: null, optionUrls: {}, loading: false };
const slide = (type: SlideType, content: Partial<SlideContent> = {}): EditorQuestion => {
  const base = newQuestion(type, "en");
  return {
    ...base,
    prompt: "Prompt text",
    explanation: "Because.",
    content: { ...defaultContent(type), ...content } as SlideContent,
    options: base.options.map((o, i) => ({ ...o, text: type === "TRUE_FALSE" ? o.text : ["Mercury", "Venus", "Earth", "Mars"][i] })),
  };
};
const show = (question: EditorQuestion, role: "host" | "player", phase: "during" | "after" = "during", onSubmit = vi.fn(async () => true)) => {
  const view = previewView({ ...blankQuiz(), questions: [question] }, 0, phase, role, NOW);
  const result = render(
    role === "host" ? (
      <HostStage view={view as HostView} media={media} clock={clock} presentation={false} />
    ) : (
      <PlayerStage view={view as ParticipantView} media={media} clock={clock} onSubmit={onSubmit} />
    ),
  );
  return { ...result, onSubmit };
};

describe("every slide, on both screens", () => {
  for (const type of SLIDE_TYPES)
    for (const role of ["host", "player"] as const)
      it(`shows ${type} to the ${role}, before and after`, () => {
        for (const phase of ["during", "after"] as const) {
          const { container, unmount } = show(slide(type), role, phase);
          // A player's reveal leads with how they did, not the question.
          const own = role === "player" && phase === "after" && SLIDE_FACTS[type].scored;
          expect(container.textContent).toContain(own ? "Correct!" : "Prompt text");
          unmount();
        }
      });
});

describe("player", () => {
  it("gets no answer controls on presentation slides", () => {
    for (const type of ["TITLE", "IMAGE", "LEADERBOARD"] as const) {
      const { unmount } = show(slide(type), "player");
      expect(screen.queryAllByRole("button")).toHaveLength(0);
      unmount();
    }
  });

  it("orders a puzzle with buttons and sends the order", async () => {
    const user = userEvent.setup();
    const question = slide("PUZZLE");
    const { onSubmit } = show(question, "player");
    const items = () => within(screen.getByRole("list", { name: "Items to put in order" })).getAllByRole("listitem").map((li) => li.textContent!.replace(/^\d/, ""));
    expect(items()).toEqual(["Venus", "Earth", "Mars", "Mercury"]);
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: "Move Mercury up" }));
    expect(items()).toEqual(["Mercury", "Venus", "Earth", "Mars"]);
    await user.click(screen.getByRole("button", { name: "Submit my order" }));
    expect(onSubmit).toHaveBeenCalledWith(question.options.map((o) => o.key));
    expect(screen.getByText("Your order is in. Waiting for everyone else…")).toBeInTheDocument();
  });

  it("can change a vote only when the poll allows it", async () => {
    const user = userEvent.setup();
    const open = show(slide("POLL"), "player");
    await user.click(screen.getByRole("button", { name: /Venus/ }));
    await user.click(screen.getByRole("button", { name: "Change my vote" }));
    await user.click(screen.getByRole("button", { name: /Earth/ }));
    expect(open.onSubmit).toHaveBeenCalledTimes(2);
    open.unmount();
    show(slide("POLL", { allowChange: false }), "player");
    await user.click(screen.getByRole("button", { name: /Venus/ }));
    expect(screen.queryByRole("button", { name: "Change my vote" })).not.toBeInTheDocument();
  });

  it("gets the answer back when the server refuses it", async () => {
    const user = userEvent.setup();
    show(slide("SINGLE_CHOICE"), "player", "during", vi.fn(async () => false));
    await user.click(screen.getByRole("button", { name: /Venus/ }));
    expect(await screen.findByRole("button", { name: /Venus/ })).toBeEnabled();
  });
});

describe("video", () => {
  it("embeds only the address we build, sandboxed", () => {
    const { container } = show(slide("VIDEO", { source: { kind: "youtube", videoId: "dQw4w9WgXcQ" } }), "player");
    const frame = container.querySelector("iframe")!;
    expect(new URL(frame.src).origin).toBe("https://www.youtube-nocookie.com");
    expect(frame.getAttribute("sandbox")).not.toContain("top-navigation");
  });

  it("reads Vimeo's own position, so nobody in step is pulled back", () => {
    vi.useFakeTimers();
    const at = new Date().toISOString();
    const { container } = render(
      <VideoPlayer
        source={{ kind: "vimeo", videoId: "22439234", hash: null }}
        uploadUrl={null}
        title=""
        video={{ status: "playing", positionMs: 0, at }}
        clock={{ now: () => Date.now() }}
        role="player"
        follow
        controls={false}
      />,
    );
    const { contentWindow } = container.querySelector("iframe")!;
    const sent = vi.spyOn(contentWindow!, "postMessage");
    const says = (data: object) =>
      act(() => {
        window.dispatchEvent(new MessageEvent("message", { origin: "https://player.vimeo.com", source: contentWindow, data: JSON.stringify(data) }));
      });
    says({ event: "ready" });
    says({ event: "play" });
    act(() => void vi.advanceTimersByTime(4900));
    says({ event: "playProgress", data: { seconds: 4.9 } });
    act(() => void vi.advanceTimersByTime(200));
    const methods = sent.mock.calls.map(([message]) => JSON.parse(message as unknown as string).method);
    expect(methods).toContain("play");
    expect(methods).not.toContain("setCurrentTime");
    vi.useRealTimers();
  });

  it("explains itself instead of showing an empty player", () => {
    show(slide("VIDEO"), "player");
    expect(screen.getByText("This video can't play here")).toBeInTheDocument();
  });
});

describe("host", () => {
  it("shows shares for a poll and for true or false", () => {
    const poll = show(slide("POLL"), "host", "after");
    expect(poll.container.textContent).toContain("50%");
    expect(screen.getByText("4 people voted")).toBeInTheDocument();
    poll.unmount();
    expect(show(slide("TRUE_FALSE"), "host", "after").container.textContent).toMatch(/75% · 3/);
  });

  it("keeps first place back until it's revealed", () => {
    const early = show(slide("LEADERBOARD"), "host");
    expect(early.container.textContent).toContain("Leo");
    expect(early.container.textContent).not.toContain("Maya");
    early.unmount();
    expect(show(slide("LEADERBOARD"), "host", "after").container.textContent).toContain("Maya");
  });
});
