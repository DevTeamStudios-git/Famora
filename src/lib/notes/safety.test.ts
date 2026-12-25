// Everything a hostile paste, file or device could put into a note.
import { describe, expect, it } from "vitest";
import { cleanHtml, PASTE_CHARS } from "@/lib/notes/html";
import { noteToHtml } from "@/lib/notes/export";
import { noteFieldsSchema } from "@/lib/notes/records";
import { normalizeNoteContent, noteTagsSchema, noteTitleSchema, safeNoteLink } from "@/lib/notebook";

const PAYLOADS = [
  `<img src=x onerror="alert(1)">`,
  `<script>alert(1)</script><p onclick="alert(1)">x</p>`,
  `<svg><script>alert(1)</script><a xlink:href="javascript:alert(1)">x</a></svg>`,
  `<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">`,
  `<iframe srcdoc="<script>alert(1)</script>"></iframe><object data="x"></object><embed src="x">`,
  `<a href="javascript:alert(1)">a</a><a href=" java\nscript:alert(1)">b</a><a href="data:text/html,x">c</a><a href="vbscript:x">d</a>`,
  `<form action="https://evil.test"><input name="x" autofocus onfocus="alert(1)"><button formaction="javascript:alert(1)">x</button></form>`,
  `<p style="background:url(https://evil.test/x)" class="x" id="y">x</p><base href="https://evil.test/"><meta http-equiv="refresh" content="0;url=https://evil.test">`,
  `<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>`,
  `<template><img src=x onerror=alert(1)></template><!--[if IE]><script>alert(1)</script><![endif]-->`,
];
describe("hostile text", () => {
  it("leaves nothing in pasted HTML that could run, load or send", () => {
    for (const payload of PAYLOADS) {
      const once = cleanHtml(payload);
      const page = new DOMParser().parseFromString(once, "text/html");
      expect(page.querySelector("script,style,iframe,object,embed,svg,math,form,button,link,meta,base,template,noscript"), payload).toBeNull();
      for (const element of page.body.querySelectorAll("*"))
        for (const { name, value } of element.attributes) {
          expect(name, payload).not.toMatch(/^on|^srcdoc|^id$/);
          if (name === "src") expect(value, payload).toMatch(/^https:|^data:image\/(png|jpeg|gif|webp);base64,/);
          if (name === "style") expect(value, payload).not.toMatch(/url|expression|var\(|@|position/i);
          if (name === "href") expect(safeNoteLink(value), payload).toBe(true);
        }
      expect(cleanHtml(once), payload).toBe(once);
    }
  });
  it("keeps what a note can hold", () => {
    const html = `<h2>Trip</h2><p><strong>Bold</strong> <a href="https://a.test/x">link</a></p><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Bag</p></li></ul><pre><code class="language-js">a &lt; b</code></pre>`;
    expect(cleanHtml(html)).toBe(html);
    expect(cleanHtml("<p>x</p>".repeat(PASTE_CHARS / 8 + 1))).toBe("");
  });
  it("refuses links that are not links", () => {
    for (const link of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\nscript:alert(1)", "\u0001javascript:alert(1)", "data:text/html,x", "blob:https://a.test/x", "file:///etc/passwd", "//a.test", ""]) {
      expect(safeNoteLink(link), link).toBe(false);
      expect(() => normalizeNoteContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: link } }] }] }] }), link).toThrow();
    }
  });
  it("drops attributes nobody asked for and refuses unknown nodes", () => {
    const note = normalizeNoteContent({ type: "doc", content: [{ type: "paragraph", attrs: { onclick: "x", style: "y" }, content: [{ type: "text", text: "a", marks: [{ type: "bold", attrs: { style: "x" } }] }] }] });
    expect(JSON.stringify(note)).not.toMatch(/onclick|style/);
    for (const type of ["script", "image", "iframe", "__proto__"]) expect(() => normalizeNoteContent({ type: "doc", content: [{ type }] })).toThrow();
  });
  it("writes text as text when it makes HTML", () => {
    const html = noteToHtml({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: PAYLOADS[0], marks: [{ type: "link", attrs: { href: `https://a.test/"onmouseover="alert(1)` } }] }] }] });
    const page = new DOMParser().parseFromString(html, "text/html");
    expect(page.querySelector("img")).toBeNull();
    expect([...page.querySelector("a")!.attributes].map((attribute) => attribute.name)).toEqual(["href", "rel"]);
  });
  it("makes titles and labels one plain line that the database can store", () => {
    expect(noteTitleSchema.parse(" a\u0000b\nc\u202Ed ")).toBe("ab cd");
    expect(noteTitleSchema.parse("half \ud83d emoji")).toBe("half \ufffd emoji");
    expect(noteTitleSchema.parse(PAYLOADS[0])).toBe(PAYLOADS[0]);
    expect(() => noteTitleSchema.parse("\n\u0000 ")).toThrow();
    expect(noteTagsSchema.parse(["b", "a", "b"])).toEqual(["a", "b"]);
    expect(JSON.stringify(normalizeNoteContent("a\u0000b"))).toContain('"ab"');
  });
  it("refuses a lock that carries readable text along", () => {
    const sealed = { v: 1, kdf: "PBKDF2-SHA256", rounds: 600_000, salt: "A".repeat(22) + "==", iv: "A".repeat(16), data: "AAAA" };
    const fields = { title: "Locked", content: null, sealed, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} };
    expect(noteFieldsSchema.safeParse(fields).success).toBe(true);
    for (const change of [{ sealed: { ...sealed, hint: "my cat" } }, { sealed: { ...sealed, rounds: 1000 } }, { tags: ["bank"] }, { content: { type: "doc", content: [] } }, { sealed: null }])
      expect(noteFieldsSchema.safeParse({ ...fields, ...change }).success, JSON.stringify(change)).toBe(false);
  });
});
