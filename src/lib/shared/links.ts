import { parseVideoUrl } from "@/lib/games/builder/slides";
import { LINK_MAX_LENGTH } from "@/lib/shared/config";

export type SharedLink = {
  /** The address as it is stored and opened. */
  url: string;
  domain: string;
  /** Plain http: shown with a "not secure" mark. */
  secure: boolean;
  youtubeId: string | null;
  /** Equal for two addresses of the same page; used to spot duplicates. */
  key: string;
};

const TRACKING = /^(utm_\w+|fbclid|gclid|igshid|mc_cid|mc_eid)$/i;

/** Reads a pasted address. Only http(s) without a user name is accepted. */
export function parseSharedLink(input: string): SharedLink | null {
  const text = input.trim();
  if (!text || text.length > LINK_MAX_LENGTH || !/^https?:\/\//i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname) return null;
  if (url.username || url.password || url.href.length > LINK_MAX_LENGTH) return null;

  const video = parseVideoUrl(url.href);
  const youtubeId = video?.kind === "youtube" ? video.videoId : null;
  const domain = url.hostname.replace(/^www\./, "");
  const query = [...url.searchParams].filter(([name]) => !TRACKING.test(name));
  const search = new URLSearchParams(query).toString();
  return {
    url: url.href,
    domain,
    secure: url.protocol === "https:",
    youtubeId,
    key: youtubeId
      ? `youtube:${youtubeId}`
      : `${domain}${url.port ? `:${url.port}` : ""}${url.pathname.replace(/\/+$/, "")}${search ? `?${search}` : ""}`,
  };
}
