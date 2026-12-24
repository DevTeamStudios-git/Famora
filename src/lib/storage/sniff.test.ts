// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { compoundFile, ooxml, WORD, zip } from "../../../e2e-auth/sample-files";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: vi.fn() }));

import { detectOffice, detectType } from "@/lib/storage/sniff";

const text = (value: string) => new TextEncoder().encode(value);
const latin = (value: string) => Uint8Array.from(value, (c) => c.charCodeAt(0));
const padded = (value: string, size = 5000) => {
  const bytes = new Uint8Array(size);
  bytes.set(latin(value));
  return bytes;
};
const webm = (codecs: string) => padded(`\x1a\x45\xdf\xa3\x01\0\0\0\0\0\0\x1f\x42\x82\x84webm${codecs}`);

describe("detectType", () => {
  it.each([
    ["a.wav", padded("RIFF\0\0\0\0WAVEfmt "), "audio/wav"],
    ["a.flac", padded("fLaC\0\0\0\x22"), "audio/flac"],
    ["a.m4a", padded("\0\0\0\x20ftypM4A \0\0\0\0"), "audio/mp4"],
    ["a.m4a", padded("\0\0\0\x20ftypmp42\0\0\0\0"), "audio/mp4"],
    ["a.mp4", padded("\0\0\0\x20ftypisom\0\0\0\0"), "video/mp4"],
    ["a.mov", padded("\0\0\0\x14ftypqt  \0\0\0\0"), "video/quicktime"],
    ["a.webm", webm("A_OPUS"), "audio/webm"],
    ["a.webm", webm("V_VP9A_OPUS"), "video/webm"],
    ["a.pdf", text("%PDF-1.7\n"), "application/pdf"],
  ])("%s", async (name, bytes, mime) => {
    expect(await detectType(name, bytes)).toEqual({ mime });
  });

  it("goes by the bytes, not the name", async () => {
    expect(await detectType("photo.png", text("%PDF-1.7\n"))).toEqual({ mime: "application/pdf" });
    expect(await detectType("notes.txt", padded("MZ\x90\0"))).toEqual({ mime: "application/x-msdownload" });
    expect(await detectType("notes.txt", new Uint8Array([1, 2, 0, 4, 5]))).toBeNull();
    expect(await detectType("page.html", text("<p>Hi</p>"))).toBeNull();
  });

  it("keeps the first lines of a text", async () => {
    const lines = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join("\r\n");
    expect(await detectType("a.txt", text(lines))).toEqual({
      mime: "text/plain",
      excerpt: "Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6\nLine 7\nLine 8",
    });
    expect(await detectType("a.md", text("# Été"))).toEqual({ mime: "text/markdown", excerpt: "# Été" });
    // The read stops in the middle of the last letter.
    expect(await detectType("a.txt", text("Café").subarray(0, 4))).toMatchObject({ mime: "text/plain" });
    // An old Windows note.
    expect(await detectType("a.txt", latin("Caf\xe9 au lait"))).toEqual({ mime: "text/plain", excerpt: "Café au lait" });
  });
});

describe("Office files", () => {
  const whole = async (name: string, bytes: Uint8Array) => {
    const found = await detectType(name, bytes);
    return found === "needsAll" ? detectOffice(bytes) : found;
  };
  it.each([
    ["a.doc", compoundFile("WordDocument"), "application/msword"],
    ["a.xls", compoundFile("Workbook"), "application/vnd.ms-excel"],
    ["a.ppt", compoundFile("PowerPoint Document"), "application/vnd.ms-powerpoint"],
    ["a.docx", ooxml(WORD), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ])("%s", async (name, bytes, mime) => {
    expect(await whole(name, bytes)).toEqual({ mime });
  });
  it("refuses installers and archives", async () => {
    expect(await whole("a.doc", compoundFile("SomethingElse"))).toBeNull();
    expect(await whole("a.docx", zip({ "run.bat": "del" }))).toBeNull();
  });
  it("reads the whole file when its start isn't enough", async () => {
    expect(await detectType("a.docx", ooxml(WORD).subarray(0, 60))).toBe("needsAll");
  });
});
