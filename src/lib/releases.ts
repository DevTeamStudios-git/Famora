/**
 * Latest public GitHub Release of Famora: the Android APK plus the desktop
 * installers whenever the Desktop Release workflow has published them.
 *
 * The download page fetches this at most once every ~7 minutes so the public
 * GitHub API stays well inside its unauthenticated rate limit.
 */

export const GITHUB_REPO = "DevTeamStudios-git/Famora";
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

/** ~7 minutes: how often the GitHub API is queried for a new release. */
export const RELEASE_REVALIDATE_SECONDS = 7 * 60;

export type PlatformId = "android" | "windows" | "macos" | "linux";

export const PLATFORM_IDS: readonly PlatformId[] = [
  "android",
  "windows",
  "macos",
  "linux",
];

export type AssetFormat =
  | "apk"
  | "exe"
  | "msi"
  | "dmg"
  | "zip"
  | "appimage"
  | "deb"
  | "rpm";

export type AssetArch = "arm64" | "x64" | "universal";

export interface ReleaseChecksum {
  name: string;
  url: string;
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
  downloadCount: number;
  platform: PlatformId;
  format: AssetFormat;
  arch: AssetArch | null;
  checksum: ReleaseChecksum | null;
}

export interface ReleaseInfo {
  tag: string;
  /** The tag without its leading "v", e.g. "1.4". */
  version: string;
  name: string;
  url: string;
  publishedAt: string | null;
  notes: string;
  assets: ReleaseAsset[];
}

export type LatestReleaseResult =
  | { status: "ok"; release: ReleaseInfo }
  | { status: "unavailable" };

const EXTENSIONS: ReadonlyArray<
  readonly [string, AssetFormat, PlatformId, number]
> = [
  [".apk", "apk", "android", 0],
  [".exe", "exe", "windows", 0],
  [".msi", "msi", "windows", 1],
  [".dmg", "dmg", "macos", 0],
  [".zip", "zip", "macos", 1],
  [".appimage", "appimage", "linux", 0],
  [".deb", "deb", "linux", 1],
  [".rpm", "rpm", "linux", 2],
];

const FORMAT_RANK = new Map<AssetFormat, number>(
  EXTENSIONS.map(([, format, , rank]) => [format, rank]),
);

const ARCH_RANK: Record<AssetArch, number> = {
  x64: 0,
  arm64: 1,
  universal: 2,
};

function formatFor(name: string) {
  const lower = name.toLowerCase();
  return EXTENSIONS.find(([extension]) => lower.endsWith(extension)) ?? null;
}

function detectArch(name: string): AssetArch | null {
  const lower = name.toLowerCase();
  if (/(^|[^a-z0-9])(arm64|aarch64)([^a-z0-9]|$)/.test(lower)) return "arm64";
  if (/(^|[^a-z0-9])(x64|x86_64|amd64|intel)([^a-z0-9]|$)/.test(lower))
    return "x64";
  if (lower.includes("universal")) return "universal";
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function isHttpsUrl(value: string): boolean {
  return value.startsWith("https://");
}

/**
 * Turns a GitHub "get latest release" payload into the installers the
 * download page shows. Update metadata (.yml, .blockmap) and checksum files
 * are hidden from the list; `.sha256` files are attached to their asset.
 * Returns null for drafts, prereleases and malformed payloads.
 */
export function parseRelease(raw: unknown): ReleaseInfo | null {
  if (!isRecord(raw)) return null;
  if (raw.draft === true || raw.prerelease === true) return null;

  const tag = asString(raw.tag_name);
  const url = asString(raw.html_url);
  if (!tag || !url || !isHttpsUrl(url)) return null;
  if (!Array.isArray(raw.assets)) return null;

  const checksums = new Map<string, ReleaseChecksum>();
  for (const item of raw.assets) {
    if (!isRecord(item)) continue;
    const name = asString(item.name);
    const assetUrl = asString(item.browser_download_url);
    if (!name || !assetUrl || !isHttpsUrl(assetUrl)) continue;
    if (name.toLowerCase().endsWith(".sha256")) {
      const target = name.slice(0, -".sha256".length).toLowerCase();
      checksums.set(target, { name, url: assetUrl });
    }
  }

  const assets: ReleaseAsset[] = [];
  for (const item of raw.assets) {
    if (!isRecord(item)) continue;
    const name = asString(item.name);
    const assetUrl = asString(item.browser_download_url);
    if (!name || !assetUrl || !isHttpsUrl(assetUrl)) continue;

    const match = formatFor(name);
    if (!match) continue;
    const [, format, platform] = match;

    assets.push({
      name,
      url: assetUrl,
      size: asCount(item.size),
      downloadCount: asCount(item.download_count),
      platform,
      format,
      arch: detectArch(name),
      checksum: checksums.get(name.toLowerCase()) ?? null,
    });
  }

  assets.sort(
    (a, b) =>
      PLATFORM_IDS.indexOf(a.platform) - PLATFORM_IDS.indexOf(b.platform) ||
      (FORMAT_RANK.get(a.format) ?? 0) - (FORMAT_RANK.get(b.format) ?? 0) ||
      (a.arch ? ARCH_RANK[a.arch] : 0) - (b.arch ? ARCH_RANK[b.arch] : 0) ||
      a.name.localeCompare(b.name),
  );

  const publishedAt = asString(raw.published_at);

  return {
    tag,
    version: tag.replace(/^v(?=\d)/i, ""),
    name: asString(raw.name) ?? tag,
    url,
    publishedAt,
    notes: typeof raw.body === "string" ? raw.body : "",
    assets,
  };
}

/** Fetches the latest published release, cached for ~7 minutes. */
export async function fetchLatestRelease(): Promise<LatestReleaseResult> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Famora-Download-Page",
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const response = await fetch(LATEST_RELEASE_API_URL, {
      headers,
      cache: "force-cache",
      next: { revalidate: RELEASE_REVALIDATE_SECONDS },
    });
    if (!response.ok) return { status: "unavailable" };
    const release = parseRelease(await response.json());
    return release
      ? { status: "ok", release }
      : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

/** Human-readable file size, e.g. "39.7 MB". Empty when unknown. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

/** Formats an ISO release date for the given locale; null when unknown. */
export function formatReleaseDate(
  iso: string | null,
  locale: string,
): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}
