import type { Metadata } from "next";
import Link from "next/link";
import { forwardRef, type AnchorHTMLAttributes } from "react";
import {
  ArrowUpRight,
  Download,
  Laptop,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
} from "lucide-react";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { FamoraMark } from "@/components/layout/famora-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { Locale } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import type { Translator } from "@/lib/i18n/types";
import {
  fetchLatestRelease,
  formatBytes,
  formatReleaseDate,
  RELEASES_PAGE_URL,
  type AssetArch,
  type AssetFormat,
  type PlatformId,
  type ReleaseAsset,
} from "@/lib/releases";
import { cn } from "@/lib/utils";

// The GitHub release lookup is cached for 7 minutes (RELEASE_REVALIDATE_SECONDS).
export const revalidate = 420;

const DATE_LOCALES: Record<Locale, string> = {
  en: "en-US",
  fr: "fr-FR",
  es: "es-ES",
  de: "de-DE",
  pt: "pt-BR",
  it: "it-IT",
};

const PLATFORM_CARDS: Array<{
  id: PlatformId;
  icon: typeof Smartphone;
  label: string;
  description: string;
  empty: string;
}> = [
  {
    id: "android",
    icon: Smartphone,
    label: "Android",
    description: "Phones and tablets · Android 7.0 or newer",
    empty: "No Android build is included in this release.",
  },
  {
    id: "windows",
    icon: Monitor,
    label: "Windows",
    description: "64-bit installer for Windows",
    empty:
      "The desktop app is not part of a release yet. It will appear here as soon as it is published.",
  },
  {
    id: "macos",
    icon: Laptop,
    label: "macOS",
    description: "Disk image for Intel and Apple Silicon Macs",
    empty:
      "The desktop app is not part of a release yet. It will appear here as soon as it is published.",
  },
  {
    id: "linux",
    icon: Terminal,
    label: "Linux",
    description: "AppImage and Debian package for 64-bit Linux",
    empty:
      "The desktop app is not part of a release yet. It will appear here as soon as it is published.",
  },
];

const HERO_COPY = {
  description:
    "Chat, plan, share photos and play together — on your phone and on your computer. Download the apps here and sign in with your approved Google account.",
};

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t("Download Famora"),
    description: t(HERO_COPY.description),
  };
}

function formatLabel(t: Translator, format: AssetFormat): string {
  switch (format) {
    case "apk":
      return t("Android APK");
    case "exe":
      return t("Windows installer");
    case "msi":
      return t("MSI installer");
    case "dmg":
      return t("macOS disk image");
    case "zip":
      return t("macOS archive");
    case "appimage":
      return t("AppImage");
    case "deb":
      return t("Debian package");
    case "rpm":
      return t("RPM package");
  }
}

function archLabel(t: Translator, platform: PlatformId, arch: AssetArch): string {
  if (platform === "macos") {
    if (arch === "arm64") return t("Apple Silicon");
    if (arch === "x64") return t("Intel");
    return t("Universal");
  }
  if (arch === "x64") return t("64-bit");
  if (arch === "arm64") return t("ARM64");
  return t("Universal");
}

function AssetLink({
  asset,
  platform,
  t,
}: {
  asset: ReleaseAsset;
  platform: PlatformId;
  t: Translator;
}) {
  const size = formatBytes(asset.size);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      <a
        href={asset.url}
        aria-label={t("Download {name}", { name: asset.name })}
        className="group flex items-center gap-3 px-3.5 py-3 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-foreground">
              {formatLabel(t, asset.format)}
            </span>
            {asset.arch ? (
              <Badge variant="secondary" className="font-normal">
                {archLabel(t, platform, asset.arch)}
              </Badge>
            ) : null}
          </span>
          <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
            {asset.name}
          </span>
        </span>
        {size ? (
          <span className="shrink-0 text-xs tabular text-muted-foreground">
            {size}
          </span>
        ) : null}
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
          <Download className="size-4" aria-hidden />
        </span>
      </a>
      {asset.checksum ? (
        <div className="flex items-center gap-1.5 border-t border-border bg-card px-3.5 py-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden />
          <a
            href={asset.checksum.url}
            className="min-w-0 truncate underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("SHA-256 checksum")}{" "}
            <span className="font-mono">({asset.checksum.name})</span>
          </a>
        </div>
      ) : null}
    </div>
  );
}

function PlatformCard({
  platform,
  assets,
  t,
}: {
  platform: (typeof PLATFORM_CARDS)[number];
  assets: ReleaseAsset[];
  t: Translator;
}) {
  const available = assets.length > 0;
  const Icon = platform.icon;
  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-start gap-3.5 space-y-0">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            available
              ? "bg-accent text-accent-foreground"
              : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-[17px]">{t(platform.label)}</CardTitle>
            <Badge variant={available ? "success" : "muted"}>
              {available ? t("Available") : t("Not published yet")}
            </Badge>
          </div>
          <CardDescription className="mt-1">
            {t(platform.description)}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="mt-auto space-y-2">
        {available ? (
          assets.map((asset) => (
            <AssetLink
              key={asset.name}
              asset={asset}
              platform={platform.id}
              t={t}
            />
          ))
        ) : (
          <p className="rounded-xl border border-dashed border-border px-3.5 py-4 text-sm leading-relaxed text-muted-foreground">
            {t(platform.empty)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

const ExternalLink = forwardRef<
  HTMLAnchorElement,
  AnchorHTMLAttributes<HTMLAnchorElement>
>(function ExternalLink({ className, children, ...props }, ref) {
  return (
    <a
      ref={ref}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      {...props}
    >
      {children}
    </a>
  );
});

export default async function DownloadPage() {
  const [{ locale, t }, latest] = await Promise.all([
    getI18n(),
    fetchLatestRelease(),
  ]);
  const release = latest.status === "ok" ? latest.release : null;
  const published = release
    ? formatReleaseDate(release.publishedAt, DATE_LOCALES[locale])
    : null;
  const hasAssets = (release?.assets.length ?? 0) > 0;

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FamoraMark className="size-8" />
            <span className="text-base font-semibold tracking-tight">
              Famora
            </span>
          </Link>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <LanguageSwitcher compact />
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">{t("Sign in")}</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
        <section className="max-w-2xl">
          {release ? (
            <Badge variant="success" className="mb-4">
              {t("Latest release")}
              <span className="font-mono font-normal">{release.tag}</span>
            </Badge>
          ) : null}
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            {t("Famora, wherever your family is.")}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            {t(HERO_COPY.description)}
          </p>
          {release ? (
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
              <span className="tabular">
                {published
                  ? t("Version {version} · Published {date}", {
                      version: release.version,
                      date: published,
                    })
                  : t("Version {version}", { version: release.version })}
              </span>
              <ExternalLink
                href={release.url}
                className="inline-flex items-center gap-1 rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("Release notes")}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </ExternalLink>
            </div>
          ) : null}
        </section>

        {latest.status === "ok" && release ? (
          <>
            <section className="mt-10" aria-labelledby="platforms-heading">
              <div className="flex flex-col gap-1">
                <h2 id="platforms-heading" className="text-base font-medium">
                  {t("Choose your platform")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t("Downloads are served straight from GitHub Releases.")}
                </p>
              </div>

              {hasAssets ? (
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  {PLATFORM_CARDS.map((platform) => (
                    <PlatformCard
                      key={platform.id}
                      platform={platform}
                      assets={release.assets.filter(
                        (asset) => asset.platform === platform.id,
                      )}
                      t={t}
                    />
                  ))}
                </div>
              ) : (
                <Card className="mt-5">
                  <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                    <p className="text-sm text-muted-foreground">
                      {t("This release has no downloadable files yet.")}
                    </p>
                    <Button asChild variant="outline" size="sm">
                      <ExternalLink href={RELEASES_PAGE_URL}>
                        {t("Open GitHub Releases")}
                        <ArrowUpRight aria-hidden />
                      </ExternalLink>
                    </Button>
                  </CardContent>
                </Card>
              )}
            </section>

            <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-border bg-card px-4 py-3.5 text-sm leading-relaxed text-muted-foreground">
              <RefreshCw
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden
              />
              <p>
                {t(
                  "Already installed? Famora checks GitHub Releases for updates automatically, so you do not need to download again.",
                )}
              </p>
            </div>
          </>
        ) : (
          <Card className="mt-8">
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <RefreshCw className="size-4" aria-hidden />
                </span>
                <div>
                  <h2 className="text-sm font-medium">
                    {t("Could not load the latest release")}
                  </h2>
                  <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
                    {t(
                      "GitHub did not answer the release check. You can still download Famora directly from GitHub Releases.",
                    )}
                  </p>
                </div>
              </div>
              <Button asChild variant="outline" className="shrink-0">
                <ExternalLink href={RELEASES_PAGE_URL}>
                  {t("Open GitHub Releases")}
                  <ArrowUpRight aria-hidden />
                </ExternalLink>
              </Button>
            </CardContent>
          </Card>
        )}
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-6 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="max-w-xl">
            {t(
              "Famora is private: only Google accounts approved by your Family Chief can access this family.",
            )}
          </p>
          <ExternalLink
            href={RELEASES_PAGE_URL}
            className="inline-flex shrink-0 items-center gap-1 self-start rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:self-auto"
          >
            {t("All releases")}
            <ArrowUpRight className="size-3.5" aria-hidden />
          </ExternalLink>
        </div>
      </footer>
    </div>
  );
}
