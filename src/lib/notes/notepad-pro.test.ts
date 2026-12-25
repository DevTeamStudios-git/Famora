// Old NotePad Pro notes: real shapes, damaged ones and hostile ones.
import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { plainText } from "@/lib/notes/text";
import { planImport, readExport, type ImportWords } from "@/lib/notes/notepad-pro";
import { EXPORT_FORMAT, NOTEPAD_KEYS, exportPage, exportScript, type ExportTexts } from "@/lib/notes/notepad-pro-export";
import { noteFieldsSchema } from "@/lib/notes/records";
import { readProps } from "@/lib/notes/props";
import type { NoteNode } from "@/lib/notebook";

if (!globalThis.crypto?.subtle) vi.stubGlobal("crypto", webcrypto);
const ME = "11111111-1111-4111-8111-111111111111";
const words: ImportWords = { untitled: "Untitled", locked: "Locked note", versions: "Earlier versions", version: (title) => `${title} (earlier)`, part: (title, number) => `${title} (${number})` };
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const documents = [
  { id: 0, title: "Untitled Document", pages: [""], firebaseId: null },
  { id: 3, title: "Trip", firebaseId: null, pages: [
    `<h1 style="font-size:2em" data-heading="1">Plan</h1>Line one<br>Line <b>two</b><div style="text-align: center;">middle</div><ul><li>[ ] Task 1</li><li>[x] Task 2</li></ul><font color="#ff0000" face="Georgia" size="5">red</font>`,
    `<div class="code-block" data-lang="python" contenteditable="true"><span class="code-lang">python</span><span class="tok">def</span> f():<br>  return 1 &lt; 2</div><p><br></p><div class="block-quote" contenteditable="true">Wise</div>
<span style="background-color: rgb(255, 235, 59);" title="Comment: check this">word</span> and<sup style="color:blue" title="the note">[*]</sup> <span class="wiki-link" data-target-id="7" onclick="wikiLinkClick(7)">[[Other]]</span>
<div class="image-wrapper"><div class="image-toolbar"><button onclick="rotateImage(this)">↻</button></div><img src="${PNG}" style="max-width: none; width: 200px; transform: rotate(90deg) scaleX(-1);"><div class="resize-handle se"></div></div>
<table border="1"><tbody><tr><th style="background:#f0f0f0">Header 1</th><th>Header 2</th></tr><tr><td>a</td><td>&nbsp;</td></tr></tbody></table>
<div style="border:2px solid #333;padding:15px;margin:10px 0;background:#f9f9f9;border-radius:5px">boxed</div>`,
  ] },
  { id: 7, title: "Other", pages: ["hello"], firebaseId: "x" },
];
const quick = [
  { id: "n_1", title: "Shop", body: "today\n[ ] milk\n[x] bread\nthanks", color: "nc-red", pinned: true, archived: false, folderId: "f_1", collaborators: { "a@b.test": "editor" }, labels: ["l_1", "gone"], reminder: 4102444800000, reminderFired: false, image: PNG, createdAt: 1700000000000, updatedAt: 1700000100000 },
  { id: "n_2", title: "Bank", body: "pin 1234", encrypted: true, pinHash: "7c9e", lockedBody: "pin 1234", color: "nc-brown", labels: [], createdAt: 1700000000000, updatedAt: 1700000000000 },
];
const real = {
  "notepad-all-documents": JSON.stringify(documents), "notepad-next-id": "8",
  "np-quick-notes": JSON.stringify(quick), "np-quick-trash": JSON.stringify([{ id: "n_3", title: "", body: "thrown away", updatedAt: 1690000000000 }]),
  "np-quick-folders": JSON.stringify([{ id: "f_1", name: "Home", color: "#5c2b29" }]), "np-quick-labels": JSON.stringify([{ id: "l_1", name: "food", color: "#0078d4" }]),
  "np-versions": JSON.stringify([{ timestamp: 1700000000000, title: "Untitled Document", pages: ["the lost first document"] }, { timestamp: 1700000000001, title: "Other", pages: ["hello"] }]),
  "np-word-goal": "500", "np-custom-template": "{{TITLE}} $& {{CONTENT}}", "np-custom-ext": ".log", theme: "light", autoCreatePages: "false", "np-autosave": "0", "np-spellcheck": "0", "np-setup-complete": "1",
};
const types = (node: NoteNode): string[] => [node.type, ...(node.content ?? []).flatMap(types)];
const find = (node: NoteNode, type: string): NoteNode[] => [...(node.type === type ? [node] : []), ...(node.content ?? []).flatMap((child) => find(child, type))];

describe("a real export", () => {
  it("brings every document with its formatting", async () => {
    const plan = await planImport(real, ME, words);
    expect(plan.problems).toEqual([]);
    expect(plan.firstBlank).toBe(true);
    expect(plan.notes.filter((note) => note.kind === "document" && !note.version).map((note) => note.title)).toEqual(["Trip", "Other"]);
    const trip = plan.notes.find((note) => note.title === "Trip")!;
    const text = plainText(trip.content);
    for (const part of ["Plan", "Line one\nLine two\nmiddle", "Task 1", "def f():\n  return 1 < 2", "Wise", "Header 1\tHeader 2", "boxed"]) expect(text).toContain(part);
    expect(types(trip.content)).toEqual(expect.arrayContaining(["heading", "taskList", "pageBreak", "codeBlock", "blockquote", "table", "textBox", "footnote", "wikiLink", "image"]));
    expect(find(trip.content, "taskItem").map((item) => item.attrs)).toEqual([{ checked: false }, { checked: true }]);
    expect(find(trip.content, "codeBlock")[0].attrs).toEqual({ language: "python" });
    expect(find(trip.content, "footnote")[0].attrs).toEqual({ text: "the note" });
    expect(find(trip.content, "wikiLink")[0].attrs).toEqual({ label: "Other", id: plan.notes.find((note) => note.title === "Other")!.id });
    expect(find(trip.content, "image")[0].attrs).toMatchObject({ width: 200, rotate: 90, flipX: true, media: trip.pictures[0].id });
    expect(find(trip.content, "paragraph").find((line) => plainText(line) === "middle")!.attrs).toEqual({ textAlign: "center" });
    expect(find(trip.content, "text").find((part) => part.text === "red")!.marks).toEqual([{ type: "textStyle", attrs: { color: "#ff0000", fontFamily: "Georgia", fontSize: "14pt" } }]);
    expect(trip.comments).toEqual([{ quote: "word", body: "check this" }]);
    expect(readProps(trip.props).goal).toBe(500);
  });
  it("brings quick notes with where they were and how they looked", async () => {
    const plan = await planImport(real, ME, words);
    const [shop, bank, thrown] = plan.notes.filter((note) => note.kind === "quick");
    expect(shop).toMatchObject({ title: "Shop", tags: ["food"], isPinned: true, status: "ACTIVE", locked: false, createdAt: "2023-11-14T22:13:20.000Z", updatedAt: "2023-11-14T22:15:00.000Z" });
    expect(types(shop.content).filter((type) => type !== "text" && type !== "paragraph")).toEqual(["doc", "image", "taskList", "taskItem", "taskItem"]);
    const home = plan.groups.find((group) => group.name === "Home")!;
    expect(readProps(shop.props)).toMatchObject({ color: "red", folder: home.id, remind: 4102444800000, reminded: null });
    expect(bank).toMatchObject({ locked: true, source: "np:locked" });
    expect(thrown).toMatchObject({ title: "thrown away", status: "TRASHED" });
    expect(plan.shared).toBe(1);
    expect(plan.settings).toEqual({ theme: "light", autosave: false, spellcheck: false, pages: false, template: { text: real["np-custom-template"], extension: ".log" } });
  });
  it("brings back what only an old version still has, apart from the documents", async () => {
    const plan = await planImport(real, ME, words);
    const versions = plan.notes.filter((note) => note.version);
    expect(versions.map((note) => plainText(note.content))).toEqual(["the lost first document"]);
    expect(versions[0]).toMatchObject({ status: "ARCHIVED", title: "Untitled Document (earlier)" });
    expect(readProps(versions[0].props).folder).toBe(plan.groups.find((group) => group.name === "Earlier versions")!.id);
  });
  it("gives the same ids each time, another one after a change, and other ones to somebody else", async () => {
    const ids = async (data: typeof real, who = ME) => (await planImport(data, who, words)).notes.map((note) => [note.id, note.otherId, note.source]);
    const first = await ids(real);
    expect(await ids(real)).toEqual(first);
    const changed = await ids({ ...real, "np-quick-notes": JSON.stringify([{ ...quick[0], body: "new" }, quick[1]]) });
    const at = first.findIndex((row, index) => row[2] !== changed[index][2]);
    expect(changed[at][0]).toBe(first[at][0]);
    expect(changed[at][1]).not.toBe(first[at][1]);
    const all = [...first, ...(await ids(real, "22222222-2222-4222-8222-222222222222"))].map((row) => row[0]);
    expect(new Set(all).size).toBe(all.length);
  });
  it("only makes notes Famora can save", async () => {
    for (const note of (await planImport(real, ME, words)).notes)
      expect(noteFieldsSchema.safeParse({ title: note.title, content: note.content, sealed: null, tags: note.tags, status: note.status, isPinned: note.isPinned, isFavorite: false, kind: note.kind, props: note.props }).success, note.title).toBe(true);
  });
});

describe("a damaged or hostile export", () => {
  it("is refused when it is something else", () => {
    for (const file of ["", "[]", "null", "{}", `{"format":"x","data":{}}`, `{"format":"${EXPORT_FORMAT}","data":[]}`, "\u0000"]) expect(readExport(file), file).toBeNull();
  });
  it("never lets the secret key or anything unknown through", () => {
    const data = readExport(JSON.stringify({ format: EXPORT_FORMAT, data: { "np-ai-key": "sk-secret", __proto__: "x", theme: "dark", other: "y", "np-versions": 5 } }));
    expect(data).toEqual({ theme: "dark" });
  });
  it("takes over what it can and says what it could not", async () => {
    const plan = await planImport({
      "notepad-all-documents": "{not json", "np-quick-folders": "5", "np-quick-labels": JSON.stringify([null, { id: 1 }, { id: "a", name: "ok", color: "javascript:x" }]),
      "np-quick-notes": JSON.stringify([null, 7, {}, { id: "n", title: 5, body: { a: 1 }, color: "x", labels: "no", folderId: {}, reminder: "soon", createdAt: "then", updatedAt: 1e300 }, { id: "good", body: "kept", labels: ["a"] }]),
      "np-quick-trash": JSON.stringify({ 0: { id: "t", body: "object list" } }), "np-versions": JSON.stringify([{ pages: 5 }, { pages: [null, "x"], timestamp: -1 }]), "np-word-goal": "NaN",
    }, ME, words);
    expect(plan.problems.map((problem) => problem.name)).toEqual(expect.arrayContaining(["notepad-all-documents", "np-quick-folders", "np-quick-labels (1)", "np-quick-notes (2)"]));
    expect(plan.notes.map((note) => plainText(note.content))).toEqual(expect.arrayContaining(["kept", "object list", "x"]));
    expect(plan.groups.find((group) => group.name === "ok")!.color).toMatch(/^#/);
  });
  it("makes hostile HTML harmless", async () => {
    const evil = `<img src=x onerror=alert(1)><script>alert(1)</script><svg onload=alert(1)></svg><a href="javascript:alert(1)" onclick="alert(1)">click</a><sup title='"><img src=x onerror=alert(1)>'>[*]</sup><span class="wiki-link" data-target-id='"><script>alert(1)</script>'>[[<b>x</b>]]</span><span title="Comment: <img src=x onerror=alert(1)>">c</span><img src="data:image/svg+xml;base64,PHN2Zz4="><iframe src="https://evil.test"></iframe><p style="background:url(https://evil.test/x);color:red">styled</p>`;
    const title = `"><img src=x onerror=alert(1)>`;
    const plan = await planImport({ "notepad-all-documents": JSON.stringify([{ id: `1" onclick="alert(1)`, title, pages: [evil] }]), "np-quick-notes": JSON.stringify([{ id: "n", title, body: evil, image: `x" onerror="alert(1)` }]) }, ME, words);
    const [document, note] = plan.notes;
    expect(document.title).toBe(title);
    // A footnote is text: it may talk about code, it is never read as code.
    expect(find(document.content, "footnote")[0].attrs!.text).toContain("onerror");
    const stored = JSON.stringify(document.content, (key, value) => (key === "text" && String(value).includes("<img") ? "" : value));
    expect(stored).not.toMatch(/javascript:|onerror|onload|onclick|evil\.test|svg/);
    expect(plainText(document.content)).toContain("click");
    expect(document.pictures).toEqual([]);
    // Plain text stays plain text, word for word.
    expect(plainText(note.content)).toBe(evil);
  });
  it("splits a text that is too long for one note and loses nothing of it", async () => {
    const lines = Array.from({ length: 6000 }, (_, index) => `line ${index} ${"word ".repeat(8)}`.trim());
    const plan = await planImport({ "notepad-all-documents": JSON.stringify([{ id: 1, title: "Long", pages: [lines.join("<br>")] }]) }, ME, words);
    expect(plan.notes.length).toBeGreaterThan(1);
    expect(plan.notes.map((note) => plainText(note.content)).join("\n")).toBe(lines.join("\n"));
    expect(new Set(plan.notes.map((note) => note.id)).size).toBe(plan.notes.length);
  });
});

describe("the export helper", () => {
  const texts: ExportTexts = { title: "T</script>", intro: "i", button: "b", done: "{documents} documents, {notes} notes", none: "nothing", blank: "first is empty", running: "app is open" };
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
  async function run() {
    const files: Blob[] = [];
    vi.stubGlobal("alert", vi.fn());
    URL.createObjectURL = (file) => { files.push(file as Blob); return "blob:x"; };
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    // The way a browser's console runs it.
    const script = document.createElement("script");
    const said = (0, globalThis.eval)(exportScript(texts)) as string;
    script.remove();
    return { said, file: files[0] ? await new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(files[0]); }) : null };
  }
  it("reads the old notes, changes nothing and leaves the secret key alone", async () => {
    for (const [key, value] of Object.entries(real)) localStorage.setItem(key, value);
    localStorage.setItem("np-ai-key", "sk-very-secret");
    localStorage.setItem("something-else", "private");
    const before = JSON.stringify({ ...localStorage });
    const { said, file } = await run();
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    expect(said).toBe("3 documents, 3 notes\n\nfirst is empty");
    expect(file).not.toMatch(/very-secret|np-ai-key|private/);
    expect(readExport(file!)).toEqual(real);
  });
  it("says so when there is nothing", async () => { expect(await run()).toEqual({ said: "nothing", file: null }); });
  it("cannot reach the key by any name it knows", () => {
    expect(NOTEPAD_KEYS).toHaveLength(15);
    expect(JSON.stringify(NOTEPAD_KEYS)).not.toMatch(/ai|key"/i);
    expect(exportScript(texts)).not.toContain("np-ai-key");
    expect(exportPage(texts).match(/<\/script>/g)).toHaveLength(1);
  });
});
