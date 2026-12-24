import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Link from "next/link";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  cancelSharedDraft: vi.fn(async () => ({ ok: true, data: undefined })),
  checkSharedUpload: vi.fn(),
  createSharedLink: vi.fn(),
  createSharedUpload: vi.fn(),
  deleteShared: vi.fn(),
  openSharedFile: vi.fn(),
  publishShared: vi.fn(),
  replaceSharedFile: vi.fn(),
  setSharedPinned: vi.fn(),
  updateShared: vi.fn(),
}));
vi.mock("@/server/actions/shared", () => actions);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/shared",
  useSearchParams: () => new URLSearchParams(),
}));

import { Markdown } from "@/components/shared/markdown";
import { OfflineLinks, PostPreview } from "@/components/shared/parts";
import { PostMenu } from "@/components/shared/post-menu";
import { ShareButton } from "@/components/shared/share-dialog";
import { RenderedHtml, Source } from "@/components/shared/viewer";
import type { SharedCard } from "@/server/queries/shared";

const post = (patch: Partial<SharedCard> = {}): SharedCard => ({
  id: "p1", type: "CODE", title: "Page", description: null, category: "OTHER", tags: [], author: { name: "Ana", avatarUrl: null },
  mine: false, createdAt: "2026-01-01T00:00:00.000Z", restricted: false, pinned: false, link: null,
  file: { name: "a.html", ext: "html", size: 10 }, preview: { excerpt: "<script>alert(1)</script>" }, imageUrl: null,
  can: { edit: false, delete: false, pin: false, download: true }, ...patch,
});
const openMenu = (name: RegExp | string) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView ??= () => {};
});

describe("previews", () => {
  it("shows file content as text only", () => {
    const { container } = render(
      <>
        <PostPreview post={post()} />
        <Source text={"<img src=x onerror=alert(1)>\n<b>two</b>\n"} />
        <Markdown source={"<img src=x>\n\n[x](javascript:alert(1)) [ok](https://a.example)"} />
      </>,
    );
    expect(container.querySelector("script, img, b")).toBeNull();
    expect(container.querySelectorAll("[data-line]")).toHaveLength(2);
    expect([...container.querySelectorAll("a")].map((a) => [a.href, a.rel])).toEqual([["https://a.example/", "noopener noreferrer"]]);
  });

  it("shows a note without its marks, or a tile when nothing is left", () => {
    const note = (excerpt: string) => post({ type: "DOCUMENT", file: { name: "a.md", ext: "md", size: 10 }, preview: { excerpt } });
    const { container, rerender } = render(<PostPreview post={note("# Plan\n\nBring *water*")} />);
    expect(container.querySelector("pre")!.textContent).toBe("PlanBring water");
    rerender(<PostPreview post={note("---")} />);
    expect(container.querySelector("pre")).toBeNull();
    expect(container.textContent).toContain("MD");
  });

  it("shows long files bit by bit, even when they are one line", () => {
    const { container } = render(<Source text={"var a=1;".repeat(20_000)} />);
    const length = () => container.querySelector("table")!.textContent!.length;
    expect(length()).toBe(100_000);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(length()).toBe(160_000);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("renders HTML in a frame that may do nothing", () => {
    render(<RenderedHtml source="<script>1</script><p>Hi" title="Page" />);
    const frame = screen.getByTitle("Rendered preview of Page");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.hasAttribute("src")).toBe(false);
    expect(frame.getAttribute("srcdoc")).toMatch(/^<!doctype html><html><head><meta http-equiv="Content-Security-Policy"/);
  });

  it("falls back to a plain tile when an image can't load", () => {
    const link = { url: "https://a.example/", domain: "a.example", secure: true };
    const { container } = render(<PostPreview post={post({ type: "LINK", file: null, preview: {}, link, imageUrl: "https://x/i.png" })} />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("a.example")).toBeTruthy();
  });
});

describe("a post's menu", () => {
  const items = () => screen.getAllByRole("menuitem").map((item) => item.textContent?.trim());
  it("offers only what is allowed", () => {
    render(<PostMenu post={post()} />);
    openMenu(/More actions/);
    expect(items()).toEqual(["Open", "Download", "Copy link"]);
  });
  it("downloads without leaving the page", async () => {
    actions.openSharedFile.mockResolvedValue({ ok: true, data: { url: "https://files.example/a" } });
    render(<PostMenu post={post()} />);
    openMenu(/More actions/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Download" }));
    await waitFor(() => expect(document.querySelector("iframe[hidden]")?.getAttribute("src")).toBe("https://files.example/a"));
    document.querySelector("iframe[hidden]")?.remove();
  });
  it("offers everything to someone who may do it, and asks before deleting", () => {
    render(<PostMenu post={post({ can: { edit: true, delete: true, pin: true, download: false } })} />);
    openMenu(/More actions/);
    expect(items()).toEqual(["Open", "Copy link", "Edit", "Pin", "Delete"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(actions.deleteShared).not.toHaveBeenCalled();
  });
});

describe("dropping a file", () => {
  /** Whether the browser is kept from opening the file by itself. */
  const drop = (type: "dragover" | "drop", types = ["Files"]) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { types, files: [], dropEffect: "copy" } });
    document.body.dispatchEvent(event);
    return event as Event & { dataTransfer: { dropEffect: string } };
  };

  it("never lets the browser leave the app, even beside an open dialog", async () => {
    render(<ShareButton people={[]} />);
    expect(drop("dragover").dataTransfer.dropEffect).toBe("copy");
    expect(await screen.findByText("Drop files to share them")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Drop files to share them")).toBeNull(), { timeout: 2000 });
    openMenu("Share");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Upload file" }));
    await screen.findByRole("dialog");
    const over = drop("dragover");
    expect([over.defaultPrevented, over.dataTransfer.dropEffect]).toEqual([true, "none"]);
    expect(drop("drop").defaultPrevented).toBe(true);
    expect(drop("drop", ["text/plain"]).defaultPrevented).toBe(false);
  });
});

describe("offline", () => {
  it("keeps links from leaving the app", () => {
    const followed = vi.fn((event: { defaultPrevented: boolean; preventDefault: () => void }) => {
      const stopped = event.defaultPrevented;
      event.preventDefault();
      return stopped;
    });
    render(<OfflineLinks><Link href="/shared/1" onClick={followed}>Post</Link></OfflineLinks>);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(screen.getByText("Post"));
    online.mockReturnValue(true);
    fireEvent.click(screen.getByText("Post"));
    online.mockRestore();
    expect(followed.mock.results.map((result) => result.value)).toEqual([true, false]);
  });
});

describe("sharing links", () => {
  const draft = (id: string, duplicate: unknown = null) => ({
    ok: true,
    data: { draftId: id, type: "LINK", title: `Title ${id}`, url: "https://a.example", preview: {}, duplicate },
  });
  const add = (url: string) => {
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: url } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
  };
  const open = async () => {
    render(<ShareButton people={[{ id: "m1", name: "Ben", avatarUrl: null }]} />);
    openMenu("Share");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Add link" }));
    return screen.findByRole("dialog");
  };

  it("keeps the good item when another fails, and can retry it", async () => {
    actions.createSharedLink
      .mockResolvedValueOnce({ ok: false, error: "Enter a link that starts with https:// or http://." })
      .mockResolvedValueOnce(draft("d1", { id: "old", title: "Old post" }))
      .mockResolvedValueOnce(draft("d2"));
    actions.publishShared
      .mockResolvedValueOnce({ ok: false, error: "This could not be shared. Please try again." })
      .mockResolvedValueOnce({ ok: true, data: { id: "x" } });
    const dialog = await open();
    add("ftp://nope");
    await within(dialog).findByText(/Enter a link that starts/);
    add("https://a.example");
    const title = await within(dialog).findByDisplayValue("Title d1");
    expect(within(dialog).getByText("Old post").closest("a")?.getAttribute("href")).toBe("/shared/old");
    fireEvent.click(within(dialog).getByRole("button", { name: /Try again/ }));
    await within(dialog).findByDisplayValue("Title d2");
    fireEvent.change(title, { target: { value: "Mine" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Share 2 items" }));
    await within(dialog).findByText("This could not be shared. Please try again.");
    expect(actions.publishShared.mock.calls.map(([input]) => [input.draftId, input.title, input.notify])).toEqual([
      ["d2", "Title d2", true],
      ["d1", "Mine", true],
    ]);
    // The one that failed is still there to share again.
    expect(within(dialog).getByDisplayValue("Title d2")).toBeTruthy();
    expect(within(dialog).queryByDisplayValue("Mine")).toBeNull();
  });

  it("needs a title and an audience, and discards drafts when closed", async () => {
    actions.createSharedLink.mockResolvedValue(draft("d1"));
    const dialog = await open();
    const share = () => within(dialog).getByRole<HTMLButtonElement>("button", { name: "Share" });
    expect(share().disabled).toBe(true);
    add("https://a.example");
    const title = await within(dialog).findByDisplayValue("Title d1");
    expect(share().disabled).toBe(false);
    fireEvent.change(title, { target: { value: " " } });
    expect(share().disabled).toBe(true);
    fireEvent.change(title, { target: { value: "Ok" } });
    fireEvent.click(within(dialog).getByLabelText("Only people I choose"));
    expect(share().disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText("Ben"));
    expect(share().disabled).toBe(false);

    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(actions.cancelSharedDraft).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(actions.cancelSharedDraft).toHaveBeenCalledWith("d1");
  });
});
