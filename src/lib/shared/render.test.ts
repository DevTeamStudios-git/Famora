import { describe, expect, it } from "vitest";
import { HOSTILE } from "../../../e2e-auth/hostile-page";
import { buildHtmlPreview } from "@/lib/shared/html-preview";
import { markdownPreview, parseMarkdown, safeUrl } from "@/lib/shared/markdown";
import { decodeSharedText, formatSize } from "@/lib/shared/text";


describe("the rendered HTML preview", () => {
  const host = "https://evil.example";
  const html = buildHtmlPreview(HOSTILE(host));
  const page = new DOMParser().parseFromString(html, "text/html");

  it("puts its own strict policy before everything else", () => {
    const first = page.head.firstElementChild as HTMLMetaElement;
    expect(first.httpEquiv).toBe("Content-Security-Policy");
    expect(first.content).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'",
    );
    expect(page.querySelectorAll("meta[http-equiv]")).toHaveLength(1);
  });

  it("drops scripts, handlers and every address", () => {
    expect(page.querySelector("script, link, base, iframe, object, embed, video, audio")).toBeNull();
    for (const element of page.querySelectorAll("*"))
      for (const { name, value } of element.attributes) {
        expect(name).not.toMatch(/^on/i);
        if (name !== "style") expect(value, `${element.localName} ${name}`).not.toMatch(/evil\.example|script:/);
      }
  });

  it("keeps the text, inline styles, data images and in-page links", () => {
    expect(page.body.textContent).toContain("Hello family");
    expect(page.querySelector("style")?.textContent).toContain("rgb(1,2,3)");
    expect(page.querySelector("#ok")?.getAttribute("src")).toMatch(/^data:image\/gif/);
    expect(page.querySelector('a[href="#part"]')).not.toBeNull();
  });
});

describe("the Markdown reader", () => {
  const text = (value: string) => ({ type: "text", text: value });

  it("gives a card the first lines as they read", () => {
    const lines = markdownPreview("# Plan\n\nBring *water* and [maps](https://a.example)\n\n- [x] tent\n- food\n  - bread\n\n2. go\n\n> soon\n\n---\n\n| A | B |\n|---|---|\n| 1 | 2 |");
    expect(lines[0]).toEqual({ text: "Plan", heading: true });
    expect(lines.slice(1).map((line) => line.text)).toEqual([
      "Bring water and maps", "☑ tent", "• food", "   • bread", "2. go", "soon", "A · B",
    ]);
    expect(markdownPreview("---")).toEqual([]);
    expect(markdownPreview("<b>x</b>")).toEqual([{ text: "<b>x</b>", heading: false }]);
    expect(markdownPreview("```\n" + "x\n".repeat(20))).toHaveLength(8);
  });

  it("reads the usual blocks", () => {
    const blocks = parseMarkdown(
      "# Title #\n\nHello\nthere\n\n- a\n  - b\n- [x] done\n\n3. three\n\n> quote\n\n```js\n<b>\n```\n\n| A | B |\n|---|:-:|\n| 1 |\n\n---",
    );
    expect(blocks.map((block) => block.type)).toEqual(["heading", "paragraph", "list", "list", "quote", "code", "table", "rule"]);
    expect(blocks[0]).toEqual({ type: "heading", level: 1, children: [text("Title")] });
    expect(blocks[1]).toEqual({ type: "paragraph", children: [text("Hello\nthere")] });
    expect(blocks[2]).toMatchObject({ ordered: false, items: [{ checked: null, blocks: [{ type: "paragraph" }, { type: "list" }] }, { checked: true }] });
    expect(blocks[3]).toMatchObject({ ordered: true, start: 3 });
    expect(blocks[5]).toEqual({ type: "code", text: "<b>" });
    expect(blocks[6]).toEqual({ type: "table", head: [[text("A")], [text("B")]], rows: [[[text("1")], []]] });
  });

  it("reads text styles", () => {
    expect(parseMarkdown("**bold** *it* `c*d*` ~~no~~ \\*x\\* snake_case_name")).toEqual([
      {
        type: "paragraph",
        children: [
          { type: "strong", children: [text("bold")] }, text(" "), { type: "em", children: [text("it")] }, text(" "),
          { type: "code", text: "c*d*" }, text(" "), { type: "del", children: [text("no")] }, text(" *x* snake_case_name"),
        ],
      },
    ]);
  });

  it("keeps HTML as text and links only to the web", () => {
    expect(parseMarkdown("<script>alert(1)</script>")).toEqual([{ type: "paragraph", children: [text("<script>alert(1)</script>")] }]);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///x", "vbscript:x", "/relative"]) expect(safeUrl(bad)).toBeNull();
    expect(JSON.stringify(parseMarkdown("[a](javascript:alert`1`) ![p](data:text/html,x)"))).not.toContain('"link"');
    // An image becomes a link, so opening a note contacts nobody.
    expect(parseMarkdown("![pic](https://a.example/p.png)")).toEqual([
      { type: "paragraph", children: [{ type: "link", url: "https://a.example/p.png", children: [text("pic")] }] },
    ]);
    expect(JSON.stringify(parseMarkdown("See https://a.example/b."))).toContain('"url":"https://a.example/b"');
  });

  it("stays fast and safe on hostile files", () => {
    for (const piece of ["*", "_", "[", "`", "> ", "- ", "[a](", "**a", "|-", "| - ", "- \n", "#", "~~~\n", "1. ", "\\", "<http://", "[x](y \""]) {
      const started = performance.now();
      parseMarkdown(piece.repeat(Math.floor(100_000 / piece.length)));
      parseMarkdown((piece.repeat(100) + "\n").repeat(300));
      expect(performance.now() - started, piece).toBeLessThan(3000);
    }
  });
});

it("decodes text and formats sizes", () => {
  expect(decodeSharedText(new TextEncoder().encode("Été"))).toBe("Été");
  expect(decodeSharedText(new Uint8Array([0xc9, 0x74, 0xe9]))).toBe("Été");
  expect(decodeSharedText(new Uint8Array([0xff, 0xfe, 0xc9, 0]))).toBe("É");
  expect([formatSize(1, "en"), formatSize(12, "en"), formatSize(2048, "en"), formatSize(1.25 * 1024 * 1024, "en")]).toEqual(["1 byte", "12 bytes", "2 kB", "1.3 MB"]);
});
