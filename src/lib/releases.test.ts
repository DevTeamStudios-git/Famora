import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchLatestRelease,
  formatBytes,
  formatReleaseDate,
  LATEST_RELEASE_API_URL,
  parseRelease,
  RELEASE_REVALIDATE_SECONDS,
} from "./releases";

const CDN = "https://github.com/DevTeamStudios-git/Famora/releases/download/v1.4";

const rawRelease = {
  tag_name: "v1.4",
  name: "Famora v1.4",
  html_url: "https://github.com/DevTeamStudios-git/Famora/releases/tag/v1.4",
  published_at: "2026-12-24T22:03:17Z",
  body: "Release notes",
  draft: false,
  prerelease: false,
  assets: [
    { name: "Famora.apk", browser_download_url: `${CDN}/Famora.apk`, size: 41602643, download_count: 4 },
    { name: "Famora.apk.sha256", browser_download_url: `${CDN}/Famora.apk.sha256`, size: 77, download_count: 1 },
    { name: "Famora-Setup-1.2.0.exe", browser_download_url: `${CDN}/Famora-Setup-1.2.0.exe`, size: 90000000, download_count: 2 },
    { name: "Famora-Setup-1.2.0.exe.blockmap", browser_download_url: `${CDN}/Famora-Setup-1.2.0.exe.blockmap`, size: 1000, download_count: 0 },
    { name: "latest.yml", browser_download_url: `${CDN}/latest.yml`, size: 300, download_count: 0 },
    { name: "Famora-1.2.0-x64.dmg", browser_download_url: `${CDN}/Famora-1.2.0-x64.dmg`, size: 100000000, download_count: 1 },
    { name: "Famora-1.2.0-arm64.dmg", browser_download_url: `${CDN}/Famora-1.2.0-arm64.dmg`, size: 95000000, download_count: 1 },
    { name: "Famora-1.2.0-x64-mac.zip", browser_download_url: `${CDN}/Famora-1.2.0-x64-mac.zip`, size: 98000000, download_count: 1 },
    { name: "Famora-1.2.0-arm64-mac.zip", browser_download_url: `${CDN}/Famora-1.2.0-arm64-mac.zip`, size: 93000000, download_count: 1 },
    { name: "latest-mac.yml", browser_download_url: `${CDN}/latest-mac.yml`, size: 300, download_count: 0 },
    { name: "Famora-1.2.0-x64.AppImage", browser_download_url: `${CDN}/Famora-1.2.0-x64.AppImage`, size: 110000000, download_count: 1 },
    { name: "Famora-1.2.0-x64.deb", browser_download_url: `${CDN}/Famora-1.2.0-x64.deb`, size: 80000000, download_count: 1 },
    { name: "Famora-1.2.0-x64.AppImage.blockmap", browser_download_url: `${CDN}/Famora-1.2.0-x64.AppImage.blockmap`, size: 1000, download_count: 0 },
    { name: "latest-linux.yml", browser_download_url: `${CDN}/latest-linux.yml`, size: 300, download_count: 0 },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("parseRelease", () => {
  it("groups installers by platform and hides update metadata", () => {
    const release = parseRelease(rawRelease);
    expect(release).not.toBeNull();
    expect(release!.tag).toBe("v1.4");
    expect(release!.version).toBe("1.4");
    expect(release!.publishedAt).toBe("2026-12-24T22:03:17Z");

    const byPlatform = (platform: string) =>
      release!.assets.filter((asset) => asset.platform === platform);

    expect(byPlatform("android")).toHaveLength(1);
    expect(byPlatform("android")[0]).toMatchObject({
      name: "Famora.apk",
      format: "apk",
      size: 41602643,
      arch: null,
      checksum: {
        name: "Famora.apk.sha256",
        url: `${CDN}/Famora.apk.sha256`,
      },
    });

    expect(byPlatform("windows")).toHaveLength(1);
    expect(byPlatform("windows")[0]).toMatchObject({
      name: "Famora-Setup-1.2.0.exe",
      format: "exe",
    });

    expect(byPlatform("macos").map((asset) => [asset.name, asset.format, asset.arch])).toEqual([
      ["Famora-1.2.0-x64.dmg", "dmg", "x64"],
      ["Famora-1.2.0-arm64.dmg", "dmg", "arm64"],
      ["Famora-1.2.0-x64-mac.zip", "zip", "x64"],
      ["Famora-1.2.0-arm64-mac.zip", "zip", "arm64"],
    ]);

    expect(byPlatform("linux").map((asset) => [asset.name, asset.format, asset.arch])).toEqual([
      ["Famora-1.2.0-x64.AppImage", "appimage", "x64"],
      ["Famora-1.2.0-x64.deb", "deb", "x64"],
    ]);

    expect(release!.assets.some((asset) => /\.(yml|blockmap|sha256)$/.test(asset.name))).toBe(false);
  });

  it("handles an Android-only release without desktop files", () => {
    const release = parseRelease({
      ...rawRelease,
      assets: rawRelease.assets.slice(0, 2),
    });
    expect(release!.assets.map((asset) => asset.name)).toEqual(["Famora.apk"]);
  });

  it("rejects drafts, prereleases, malformed payloads and insecure URLs", () => {
    expect(parseRelease(null)).toBeNull();
    expect(parseRelease({ ...rawRelease, draft: true })).toBeNull();
    expect(parseRelease({ ...rawRelease, prerelease: true })).toBeNull();
    expect(parseRelease({ ...rawRelease, html_url: "http://example.test" })).toBeNull();
    expect(parseRelease({ ...rawRelease, tag_name: "" })).toBeNull();
    expect(parseRelease({ ...rawRelease, assets: "nope" })).toBeNull();
  });

  it("ignores assets that are not https or have no installable extension", () => {
    const release = parseRelease({
      ...rawRelease,
      assets: [
        ...rawRelease.assets,
        { name: "Famora.apk", browser_download_url: "http://insecure.test/Famora.apk", size: 1 },
        { name: "Famora-1.2.0-x64.zip", browser_download_url: `${CDN}/Famora-1.2.0-x64.zip`, size: 0 },
        { name: "notes.txt", browser_download_url: `${CDN}/notes.txt`, size: 10 },
      ],
    });
    expect(release!.assets.filter((asset) => asset.platform === "android")).toHaveLength(1);
    expect(release!.assets.find((asset) => asset.name === "Famora-1.2.0-x64.zip")).toMatchObject({
      size: 0,
      arch: "x64",
      checksum: null,
    });
    expect(release!.assets.some((asset) => asset.name === "notes.txt")).toBe(false);
  });
});

describe("fetchLatestRelease", () => {
  it("asks the GitHub API for the latest release and caches it for seven minutes", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => rawRelease,
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchLatestRelease();

    expect(RELEASE_REVALIDATE_SECONDS).toBe(420);
    expect(fetchMock).toHaveBeenCalledWith(
      LATEST_RELEASE_API_URL,
      expect.objectContaining({
        cache: "force-cache",
        next: { revalidate: 420 },
        headers: expect.objectContaining({
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Famora-Download-Page",
        }),
      }),
    );
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.release.tag).toBe("v1.4");
      expect(result.release.assets.length).toBeGreaterThan(0);
    }
  });

  it("sends an optional GitHub token without exposing it in the URL", async () => {
    vi.stubEnv("GITHUB_TOKEN", "test-token");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => rawRelease,
    });
    vi.stubGlobal("fetch", fetchMock);

    await fetchLatestRelease();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(LATEST_RELEASE_API_URL);
    expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("reports unavailable instead of throwing on GitHub failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 403 }),
    );
    await expect(fetchLatestRelease()).resolves.toEqual({ status: "unavailable" });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    await expect(fetchLatestRelease()).resolves.toEqual({ status: "unavailable" });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw new SyntaxError("Bad JSON");
        },
      }),
    );
    await expect(fetchLatestRelease()).resolves.toEqual({ status: "unavailable" });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ nope: true }) }),
    );
    await expect(fetchLatestRelease()).resolves.toEqual({ status: "unavailable" });
  });
});

describe("formatBytes", () => {
  it("formats sizes compactly and tolerates unknown sizes", () => {
    expect(formatBytes(0)).toBe("");
    expect(formatBytes(-5)).toBe("");
    expect(formatBytes(Number.NaN)).toBe("");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(41602643)).toBe("40 MB");
    expect(formatBytes(10 * 1024 * 1024)).toBe("10 MB");
  });
});

describe("formatReleaseDate", () => {
  it("formats ISO dates and returns null for missing or invalid ones", () => {
    const formatted = formatReleaseDate("2026-12-24T22:03:17Z", "en-US");
    expect(formatted).toContain("2026");
    expect(formatReleaseDate(null, "en-US")).toBeNull();
    expect(formatReleaseDate("not a date", "en-US")).toBeNull();
  });
});
