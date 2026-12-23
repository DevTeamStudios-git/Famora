import "server-only";

import { fileTypeFromBuffer } from "file-type";
import { imageSize, MAX_IMAGE_SIDE, MIN_IMAGE_SIDE } from "@/lib/games/image-size";
import { TITLE_MAX } from "@/lib/shared/config";
import type { SharedLink } from "@/lib/shared/links";
import { safeFetch } from "@/server/shared/safe-fetch";

export type LinkPreview = {
  title: string | null;
  image: { bytes: Uint8Array; mime: string; ext: string } | null;
};
type Fetcher = typeof safeFetch;

const HEAD_CHARS = 512 * 1024;
/** Quoted values may hold ">". Every part is bounded, so odd pages stay fast. */
const META_TAG = /<meta\s[^<>"']{0,500}(?:(?:"[^"]{0,4000}"|'[^']{0,4000}')[^<>"']{0,500}){1,30}>/gi;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function plain(value: string): string | null {
  const text = value
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (match, dec, hex, name) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? match;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim()
    .slice(0, TITLE_MAX)
    .trim();
  return text || null;
}

/** Title and image address from a page's head. The result is plain text. */
export function readPageMeta(html: string): { title: string | null; image: string | null } {
  const meta = new Map<string, string>();
  for (const [tag] of html.slice(0, HEAD_CHARS).matchAll(META_TAG)) {
    const attribute = (name: string) => {
      const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
      return found ? (found[1] ?? found[2]) : null;
    };
    const key = (attribute("property") ?? attribute("name"))?.toLowerCase();
    const content = attribute("content");
    if (key && content && !meta.has(key)) meta.set(key, content);
  }
  const title = /<title[^>]{0,200}>([^<]{0,2000})/i.exec(html.slice(0, HEAD_CHARS))?.[1] ?? "";
  const image = meta.get("og:image") ?? meta.get("twitter:image");
  return {
    title: plain(meta.get("og:title") ?? "") ?? plain(title),
    image: image ? plainUrl(image) : null,
  };
}
const plainUrl = (value: string) => value.replace(/&amp;/gi, "&").trim();

function decodePage(body: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(body.subarray(0, 2048));
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(head)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

async function fetchImage(url: string, fetcher: Fetcher): Promise<LinkPreview["image"]> {
  try {
    const { body, truncated } = await fetcher(url);
    if (truncated) return null;
    const mime = (await fileTypeFromBuffer(body))?.mime ?? "";
    const ext = IMAGE_EXT[mime];
    const size = ext ? imageSize(body) : null;
    if (!size || Math.min(size.width, size.height) < MIN_IMAGE_SIDE || Math.max(size.width, size.height) > MAX_IMAGE_SIDE)
      return null;
    return { bytes: body, mime, ext };
  } catch {
    return null;
  }
}

/** Never throws: a link without a preview can still be shared. */
export async function fetchLinkPreview(link: SharedLink, fetcher: Fetcher = safeFetch): Promise<LinkPreview> {
  try {
    if (link.youtubeId) {
      const [info, image] = await Promise.all([
        fetcher(
          `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${link.youtubeId}`)}`,
        ).catch(() => null),
        fetchImage(`https://i.ytimg.com/vi/${link.youtubeId}/hqdefault.jpg`, fetcher),
      ]);
      const title: unknown = info ? JSON.parse(new TextDecoder().decode(info.body))?.title : null;
      return { title: typeof title === "string" ? plain(title) : null, image };
    }
    const page = await fetcher(link.url);
    if (!/^(text\/html|application\/xhtml\+xml)/.test(page.contentType)) return { title: null, image: null };
    const meta = readPageMeta(decodePage(page.body, page.contentType));
    const imageUrl = meta.image && URL.canParse(meta.image, page.url) ? new URL(meta.image, page.url).href : null;
    return { title: meta.title, image: imageUrl ? await fetchImage(imageUrl, fetcher) : null };
  } catch {
    return { title: null, image: null };
  }
}
