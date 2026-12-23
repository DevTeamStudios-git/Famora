// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseSharedLink } from "@/lib/shared/links";
import { fetchLinkPreview, readPageMeta } from "@/server/shared/link-preview";
import { BlockedAddress, directTransport, isPublicAddress, safeFetch, type Transport } from "@/server/shared/safe-fetch";

const page = (body = "<title>Hi</title>") => ({
  status: 200,
  location: null,
  contentType: "text/html",
  body: new TextEncoder().encode(body),
  truncated: false,
});
const redirect = (location: string) => ({ ...page(""), status: 302, location });
const publicDns = async () => ["93.184.215.14"];

describe("safeFetch", () => {
  it("knows which addresses are public", () => {
    for (const ip of [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
      "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:7f00:1",
      "64:ff9b::7f00:1", "2002:7f00:1::", "2001::1", "2001:db8::1", "ff02::1", "nonsense",
    ])
      expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["93.184.215.14", "8.8.8.8", "172.32.0.1", "2606:4700::1111", "2a00:1450:4007::200e"])
      expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("refuses local and disguised addresses without connecting", async () => {
    const transport = vi.fn<Transport>();
    for (const url of [
      "http://127.0.0.1/", "http://2130706433/", "http://0x7f000001/", "http://0177.0.0.1/", "http://127.1/", "http://[::1]/",
      "http://[::ffff:127.0.0.1]/", "http://169.254.169.254/latest/meta-data", "http://192.168.0.1/", "https://10.0.0.1/",
      "https://93.184.215.14:8080/", "https://user@93.184.215.14/", "file:///etc/passwd",
    ])
      await expect(safeFetch(url, { transport }), url).rejects.toBeInstanceOf(BlockedAddress);
    await expect(safeFetch("http://localhost/", { transport })).rejects.toBeInstanceOf(BlockedAddress); // real lookup
    expect(transport).not.toHaveBeenCalled();
  });

  it("refuses a name when any of its addresses is private", async () => {
    const transport = vi.fn<Transport>();
    const resolver = async () => ["93.184.215.14", "10.0.0.1"];
    await expect(safeFetch("https://mixed.example/", { transport, resolver })).rejects.toBeInstanceOf(BlockedAddress);
    expect(transport).not.toHaveBeenCalled();
  });

  it("checks every redirect", async () => {
    for (const target of ["http://localhost/", "http://127.0.0.1/", "http://169.254.169.254/", "http://[::1]/", "file:///etc/passwd"]) {
      const transport = vi.fn<Transport>().mockResolvedValue(redirect(target));
      const resolver = async (host: string) => (host === "localhost" ? ["127.0.0.1"] : publicDns());
      await expect(safeFetch("https://example.com/", { transport, resolver }), target).rejects.toBeInstanceOf(BlockedAddress);
      expect(transport).toHaveBeenCalledTimes(1);
    }
  });

  it("connects to the address it checked, even if the name changes", async () => {
    const resolver = vi.fn().mockResolvedValueOnce(["93.184.215.14"]).mockResolvedValue(["127.0.0.1"]);
    const transport = vi.fn<Transport>().mockResolvedValue(page());
    await safeFetch("https://rebind.example/", { transport, resolver });
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][1]).toBe("93.184.215.14");
  });

  it("follows three redirects at most", async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(redirect("/again"));
    await expect(safeFetch("https://example.com/", { transport, resolver: publicDns })).rejects.toThrow("Too many redirects");
    expect(transport).toHaveBeenCalledTimes(4);
  });

  it("gives up on slow names and slow sites", async () => {
    const never = () => new Promise<never>(() => {});
    await expect(safeFetch("https://example.com/", { resolver: never, timeoutMs: 30 })).rejects.toThrow("Timed out");
    await expect(safeFetch("https://example.com/", { resolver: publicDns, transport: never, timeoutMs: 30 })).rejects.toThrow("Timed out");
  });
});

describe("the real connection", () => {
  let server: http.Server;
  let port: number;
  const seen: http.IncomingHttpHeaders[] = [];
  beforeAll(async () => {
    server = http.createServer((request, response) => {
      seen.push(request.headers);
      response.setHeader("Content-Type", "text/html");
      response.setHeader("Set-Cookie", "a=b");
      if (request.url === "/slow") return void response.write("x");
      response.end("y".repeat(50_000));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  const get = (path: string, max: number, ms = 2000) =>
    directTransport(new URL(`http://name.invalid:${port}${path}`), "127.0.0.1", AbortSignal.timeout(ms), max);

  it("uses the given address, sends no cookies and stops at the cap", async () => {
    const reply = await get("/", 1000);
    expect([reply.body.length, reply.truncated]).toEqual([1000, true]);
    expect((await get("/", 100_000)).body.length).toBe(50_000);
    expect(seen.every((headers) => !headers.cookie && !headers.authorization && !headers.referer)).toBe(true);
    expect(seen[0].host).toBe(`name.invalid:${port}`);
  });
  it("stops when time is up", async () => {
    await expect(get("/slow", 1000, 50)).rejects.toThrow();
  });
});

describe("link previews", () => {
  const link = parseSharedLink("https://example.com/a")!;
  const image = new Uint8Array(100);
  image.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 0, 0, 0, 1, 0]);
  const reply = (body: Uint8Array | string, contentType = "text/html") => ({
    url: link.url,
    contentType,
    body: typeof body === "string" ? new TextEncoder().encode(body) : body,
    truncated: false,
  });

  it("reads titles as plain text", () => {
    expect(readPageMeta('<title>Old</title><meta property="og:title" content="Fish &amp; <b>chips</b> &#39;now&#39;">').title).toBe("Fish & <b>chips</b> 'now'");
    expect(readPageMeta("<title>\n A\u202e  page </title>").title).toBe("A page");
    expect(readPageMeta("<p>none</p>")).toEqual({ title: null, image: null });
  });

  it("stays fast on hostile pages", () => {
    for (const piece of ["<meta ", '<meta "', "<meta '\"", '<meta a="b" ', "<title", '<meta content="'])  {
      const started = performance.now();
      readPageMeta(piece.repeat(1_000_000 / piece.length));
      expect(performance.now() - started, piece).toBeLessThan(2000);
    }
  });

  it("copies a real image and ignores anything else", async () => {
    const fetcher = vi.fn(async (url: string) => (url.endsWith("p.png") ? reply(image, "image/png") : reply('<title>T</title><meta property="og:image" content="/p.png">')));
    expect(await fetchLinkPreview(link, fetcher)).toMatchObject({ title: "T", image: { mime: "image/png" } });
    expect(fetcher).toHaveBeenLastCalledWith("https://example.com/p.png");
    const svg = vi.fn(async (url: string) => (url.endsWith("p.png") ? reply("<svg onload=alert(1)>", "image/png") : reply('<meta property="og:image" content="/p.png">')));
    expect((await fetchLinkPreview(link, svg)).image).toBeNull();
  });

  it("falls back quietly when a site can't be read", async () => {
    const none = { title: null, image: null };
    expect(await fetchLinkPreview(link, vi.fn().mockRejectedValue(new Error("no")))).toEqual(none);
    expect(await fetchLinkPreview(link, vi.fn().mockResolvedValue(reply("%PDF", "application/pdf")))).toEqual(none);
    const video = parseSharedLink("https://youtu.be/dQw4w9WgXcQ")!;
    const youtube = vi.fn(async (url: string) => (url.includes("oembed") ? reply('{"title":"Song"}', "application/json") : reply(image, "image/jpeg")));
    expect(await fetchLinkPreview(video, youtube)).toMatchObject({ title: "Song", image: { ext: "png" } });
  });
});
