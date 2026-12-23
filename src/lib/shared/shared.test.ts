// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { compoundFile, ooxml, WORD, zip } from "../../../e2e-auth/sample-files";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_GROUPS, PERMISSIONS } from "@/lib/authorization/permissions";
import { FEATURE_KEYS_LIST } from "@/lib/realtime/registry";
import { CODE_MAX_BYTES, DOCUMENT_MAX_BYTES, SHARED_CATEGORY_LABELS, storedContentType } from "@/lib/shared/config";
import { checkSharedFile, isWordBinary } from "@/lib/shared/file-check";
import { parseSharedLink } from "@/lib/shared/links";

const text = (value: string) => new TextEncoder().encode(value);
const root = process.cwd();

const WORD_MACRO = "application/vnd.ms-word.document.macroEnabled.main+xml";
const EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";
const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0xff, 0xff, ...new Array(500).fill(0)]);
const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, ...new Array(200).fill(7)]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...new Array(60).fill(1)]);

describe("shared file checks", () => {
  it.each([
    ["a.pdf", text("%PDF-1.7\n%\u00e2\u00e3\n1 0 obj"), "application/pdf"],
    ["a.rtf", text("{\\rtf1\\ansi Hello}"), "application/rtf"],
    ["a.docx", ooxml(WORD), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["a.odt", zip({ mimetype: "application/vnd.oasis.opendocument.text", "content.xml": "<x/>" }), "application/vnd.oasis.opendocument.text"],
    ["a.doc", compoundFile("WordDocument"), "application/msword"],
    ["a.TXT", text("Bonjour à tous"), "text/plain"],
    ["a.md", text("# Title"), "text/markdown"],
    ["a.html", text("<!doctype html><p>Hi</p>"), "text/html"],
    ["a.css", text("a { color: red }"), "text/css"],
    ["a.js", text("console.log('é')"), "text/javascript"],
  ])("accepts a real %s", async (name, bytes, mime) => {
    expect(await checkSharedFile(name, bytes)).toMatchObject({ ok: true, mime });
  });

  it("rejects executables and binaries whatever they are called", async () => {
    for (const name of ["a.js", "a.css", "a.html", "a.txt", "a.md", "a.pdf", "a.doc", "a.docx", "a.odt", "a.rtf"])
      for (const bytes of [exe, elf, png]) expect((await checkSharedFile(name, bytes)).ok, name).toBe(false);
  });

  it("finds binary data hidden after a long stretch of real text", async () => {
    const bytes = new Uint8Array(200_000).fill(0x61);
    bytes[150_000] = 0;
    expect((await checkSharedFile("a.js", bytes)).ok).toBe(false);
    bytes[150_000] = 0xff;
    expect((await checkSharedFile("a.js", bytes)).ok).toBe(false);
  });

  it("rejects Excel files, installers and macro documents posing as Word", async () => {
    expect((await checkSharedFile("a.doc", compoundFile("Workbook"))).ok).toBe(false);
    expect(isWordBinary(compoundFile("WordDocument", true))).toBe(false); // only embedded in something else
    expect((await checkSharedFile("a.docx", ooxml(EXCEL))).ok).toBe(false);
    expect((await checkSharedFile("a.docx", ooxml(WORD_MACRO))).ok).toBe(false);
    expect((await checkSharedFile("a.docx", zip({ "a.txt": "hi" }))).ok).toBe(false);
  });

  it("survives a damaged container", () => {
    const bytes = compoundFile("WordDocument");
    for (let at = 24; at < bytes.length; at += 4) {
      const broken = bytes.slice();
      broken.set([0xff, 0xff, 0xff, 0x7f], at);
      expect(() => isWordBinary(broken)).not.toThrow();
    }
  });

  it("rejects other types, empty files and files over the limit", async () => {
    for (const name of ["a.png", "a.zip", "a.exe", "a.xlsx", "a.svg", "a.mp4", "a", "a.pdf.exe", "constructor", "a.toString"])
      expect((await checkSharedFile(name, text("hi"))).ok, name).toBe(false);
    expect((await checkSharedFile("a.txt", new Uint8Array())).ok).toBe(false);
    expect((await checkSharedFile("a.js", new Uint8Array(CODE_MAX_BYTES).fill(97))).ok).toBe(true);
    expect((await checkSharedFile("a.js", new Uint8Array(CODE_MAX_BYTES + 1).fill(97))).ok).toBe(false);
    expect((await checkSharedFile("a.txt", new Uint8Array(DOCUMENT_MAX_BYTES + 1).fill(97))).ok).toBe(false);
  });

  it("reads old Windows and UTF-16 notes, but not code in them", async () => {
    const legacy = new Uint8Array([0xc9, 0x74, 0xe9]); // "Été"
    expect(await checkSharedFile("a.txt", legacy)).toMatchObject({ preview: { excerpt: "Été", encoding: "windows-1252" } });
    expect((await checkSharedFile("a.js", legacy)).ok).toBe(false);
    const utf16 = new Uint8Array([0xff, 0xfe, 0xc9, 0, 0x74, 0]);
    expect(await checkSharedFile("a.txt", utf16)).toMatchObject({ preview: { excerpt: "Ét", encoding: "utf-16le" } });
    expect((await checkSharedFile("a.js", utf16)).ok).toBe(false);
  });

  it("keeps eight short lines for the card", async () => {
    const check = await checkSharedFile("a.js", text(Array.from({ length: 20 }, (_, i) => `${i}${"x".repeat(500)}`).join("\n")));
    const lines = check.ok ? check.preview.excerpt!.split("\n") : [];
    expect(lines).toHaveLength(8);
    expect(Math.max(...lines.map((l) => l.length))).toBe(160);
  });

  it("never stores code under a type a browser would run", () => {
    for (const name of ["a.html", "a.js", "a.css", "a.docx"]) expect(storedContentType(name)).toBe("application/octet-stream");
    expect(storedContentType("a.pdf")).toBe("application/pdf");
  });
});

describe("shared links", () => {
  it("accepts http and https only", () => {
    expect(parseSharedLink(" https://www.example.com/a ")).toMatchObject({ domain: "example.com", secure: true });
    expect(parseSharedLink("http://example.com")).toMatchObject({ secure: false });
    for (const bad of [
      "javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "ftp://example.com", "example.com", "//example.com",
      "https://user:pass@example.com", "https://", "", `https://example.com/${"a".repeat(2000)}`, "java\nscript:alert(1)",
    ])
      expect(parseSharedLink(bad), bad).toBeNull();
  });

  it("recognizes YouTube videos and duplicates", () => {
    const urls = ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "https://youtu.be/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"];
    expect(new Set(urls.map((url) => parseSharedLink(url)?.key))).toEqual(new Set(["youtube:dQw4w9WgXcQ"]));
    expect(parseSharedLink("https://vimeo.com/123456789")?.youtubeId).toBeNull();
    const key = (url: string) => parseSharedLink(url)?.key;
    expect(key("https://www.example.com/a/?utm_source=x#top")).toBe(key("http://example.com/a"));
    expect(key("https://example.com/a?id=1")).not.toBe(key("https://example.com/a?id=2"));
  });
});

describe("shared section registration", () => {
  const all = ["shared.read", "shared.post", "shared.delete_any", "shared.pin"] as const;
  const sql = readFileSync(path.join(root, "supabase/migrations/20261223120100_shared_section_rls.sql"), "utf8");

  it("gives members reading and posting, and chiefs moderation", () => {
    expect(PERMISSION_GROUPS.Shared).toEqual(all);
    const shared = (role: keyof typeof DEFAULT_ROLE_PERMISSIONS) =>
      DEFAULT_ROLE_PERMISSIONS[role].filter((key) => key.startsWith("shared.")).sort();
    expect(shared("MEMBER")).toEqual(["shared.post", "shared.read"]);
    for (const role of ["CO_FAMILY_CHIEF", "FAMILY_CHIEF", "HIDDEN_ADMIN"] as const) expect(shared(role)).toEqual([...all].sort());
    expect(FEATURE_KEYS_LIST).toContain("shared");
  });

  it("keeps the SQL in step with the registry and closed to clients", () => {
    for (const key of all) expect(sql).toContain(`'${key}'`);
    for (const role of ["MEMBER", "CO_FAMILY_CHIEF", "FAMILY_CHIEF", "HIDDEN_ADMIN"] as const) {
      const row = sql.match(new RegExp(`\\('${role}'::internal_role,\\s*array\\[([^\\]]*)\\]`))?.[1] ?? "";
      expect(row.match(/shared\.\w+/g)?.sort()).toEqual(DEFAULT_ROLE_PERMISSIONS[role].filter((k) => k.startsWith("shared.")).sort());
    }
    expect(sql).not.toMatch(/grant [^;]* to [^;]*(anon|authenticated)/i);
    expect(sql.match(/create policy/gi)).toHaveLength(1);
    expect(sql).toMatch(/as restrictive for all to anon, authenticated/);
  });

  it("has every text in all six languages", () => {
    const keys = new Set<string>(all.map((key) => PERMISSIONS[key]));
    for (const file of ["src/server/actions/shared.ts", "src/server/shared/access.ts", "src/lib/shared/file-check.ts"])
      for (const [, value] of readFileSync(path.join(root, file), "utf8").matchAll(/"([A-Z][^"\n]*[a-z][^"\n]*[.!?])"/g)) keys.add(value);
    for (const key of Object.values(SHARED_CATEGORY_LABELS)) keys.add(key);
    for (const key of ["All", "Documents", "Code", "Links", "Shared (section)", "New in the shared section", "A family administrator", "Notify me about shared posts"]) keys.add(key);
    const screens = ["src/components/shared", "src/app/(family)/shared", "src/app/(family)/shared/[id]", "src/app/(family)/shared/deleted"];
    for (const folder of screens)
      for (const file of readdirSync(path.join(root, folder)).filter((name) => /(?<!\.test)\.tsx?$/.test(name)))
        for (const [, value] of readFileSync(path.join(root, folder, file), "utf8").matchAll(/[?:(]\s*"([A-Z“{][^"\n]* [^"\n]*)"/g)) keys.add(value);
    expect(keys.size).toBeGreaterThan(100);
    for (const locale of ["en", "fr", "es", "de", "pt", "it"]) {
      const messages = JSON.parse(readFileSync(path.join(root, `src/lib/i18n/messages/${locale}.json`), "utf8"));
      for (const key of keys) expect(messages[key], `${locale}: ${key}`).toBeTruthy();
    }
    const fr = JSON.parse(readFileSync(path.join(root, "src/lib/i18n/messages/fr.json"), "utf8"));
    expect([fr.Shared, fr["Shared (section)"]]).toEqual(["Partagé", "Ressources"]);
  });
});
