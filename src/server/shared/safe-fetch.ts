import "server-only";

// Fetches an address a family member typed, without letting it reach anything
// private. The name is resolved here, every address it has must be public, and
// the connection goes to the address that was checked: asking DNS again could
// give a different answer. Each redirect goes through the same steps.

import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export const MAX_REDIRECTS = 3;
export const TIMEOUT_MS = 5000;
export const MAX_BYTES = 1024 * 1024;

const blocked = new net.BlockList();
for (const [range, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(range, bits, "ipv4");
// Of the public IPv6 range, the parts that are special or wrap an IPv4 address.
for (const [range, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  blocked.addSubnet(range, bits, "ipv6");
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return publicV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
  return false;
}

export class BlockedAddress extends Error {}

export type FetchedPage = { url: string; contentType: string; body: Uint8Array; truncated: boolean };
type Reply = { status: number; location: string | null; contentType: string; body: Uint8Array; truncated: boolean };
export type Transport = (url: URL, address: string, signal: AbortSignal, maxBytes: number) => Promise<Reply>;
export type Resolver = (hostname: string) => Promise<string[]>;

const resolveAll: Resolver = async (hostname) =>
  (await dns.lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);

/** One request to one checked address. No cookies, no login, no redirects. */
export const directTransport: Transport = (url, address, signal, maxBytes) =>
  new Promise((resolve, reject) => {
    const family = net.isIP(address);
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        agent: false,
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
          Accept: "text/html,application/json,image/*;q=0.8",
          "Accept-Encoding": "identity",
        },
        lookup: (_host, options, callback) =>
          options.all ? callback(null, [{ address, family }]) : callback(null, address, family),
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = (truncated: boolean) =>
          resolve({
            status: response.statusCode ?? 0,
            location: response.headers.location ?? null,
            contentType: String(response.headers["content-type"] ?? "").toLowerCase(),
            body: new Uint8Array(Buffer.concat(chunks).subarray(0, maxBytes)),
            truncated,
          });
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size > maxBytes) {
            done(true);
            response.destroy();
          }
        });
        response.on("end", () => done(false));
        response.on("error", reject);
      },
    );
    request.on("error", reject);
    request.end();
  });

/** Resolves and checks a host. Throws BlockedAddress unless all of it is public. */
async function checkedAddress(url: URL, resolver: Resolver): Promise<string> {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new BlockedAddress("scheme");
  // Default ports only: others mostly belong to internal services.
  if (url.port || url.username || url.password) throw new BlockedAddress("port or login");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host) ? [host] : await resolver(host);
  if (!addresses.length || !addresses.every(isPublicAddress)) throw new BlockedAddress("address");
  return addresses.find((address) => net.isIP(address) === 4) ?? addresses[0];
}

export async function safeFetch(
  input: string,
  {
    maxBytes = MAX_BYTES,
    timeoutMs = TIMEOUT_MS,
    resolver = resolveAll,
    transport = directTransport,
  }: { maxBytes?: number; timeoutMs?: number; resolver?: Resolver; transport?: Transport } = {},
): Promise<FetchedPage> {
  const signal = AbortSignal.timeout(timeoutMs);
  // DNS lookups can't be cancelled, so stop waiting for them instead.
  const expired = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(new Error("Timed out")), { once: true }),
  );
  expired.catch(() => {});
  let url = new URL(input);
  for (let redirects = 0; ; redirects++) {
    const address = await Promise.race([checkedAddress(url, resolver), expired]);
    const reply = await Promise.race([transport(url, address, signal, maxBytes), expired]);
    if ([301, 302, 303, 307, 308].includes(reply.status) && reply.location) {
      if (redirects >= MAX_REDIRECTS) throw new Error("Too many redirects");
      url = new URL(reply.location, url);
      continue;
    }
    if (reply.status < 200 || reply.status > 299) throw new Error(`Status ${reply.status}`);
    return { url: url.href, contentType: reply.contentType, body: reply.body, truncated: reply.truncated };
  }
}
