import { stableId } from "./ids";
import { isZone } from "./zone";

/** Names are English message keys, and what a record saves. */
export const CITIES: readonly (readonly [name: string, zone: string])[] = [
  ["New York", "America/New_York"], ["Los Angeles", "America/Los_Angeles"], ["Chicago", "America/Chicago"],
  ["Toronto", "America/Toronto"], ["São Paulo", "America/Sao_Paulo"], ["London", "Europe/London"],
  ["Paris", "Europe/Paris"], ["Berlin", "Europe/Berlin"], ["Madrid", "Europe/Madrid"], ["Rome", "Europe/Rome"],
  ["Amsterdam", "Europe/Amsterdam"], ["Moscow", "Europe/Moscow"], ["Dubai", "Asia/Dubai"],
  ["Istanbul", "Europe/Istanbul"], ["Mumbai", "Asia/Kolkata"], ["Bangkok", "Asia/Bangkok"],
  ["Singapore", "Asia/Singapore"], ["Hong Kong", "Asia/Hong_Kong"], ["Shanghai", "Asia/Shanghai"],
  ["Seoul", "Asia/Seoul"], ["Tokyo", "Asia/Tokyo"], ["Sydney", "Australia/Sydney"],
  ["Melbourne", "Australia/Melbourne"], ["Auckland", "Pacific/Auckland"], ["Honolulu", "Pacific/Honolulu"],
  ["Mexico City", "America/Mexico_City"], ["Buenos Aires", "America/Argentina/Buenos_Aires"],
  ["Johannesburg", "Africa/Johannesburg"], ["Cairo", "Africa/Cairo"], ["Lagos", "Africa/Lagos"],
  ["Nairobi", "Africa/Nairobi"], ["Riyadh", "Asia/Riyadh"], ["Jakarta", "Asia/Jakarta"], ["Taipei", "Asia/Taipei"],
  ["Kuala Lumpur", "Asia/Kuala_Lumpur"], ["Karachi", "Asia/Karachi"], ["Anchorage", "America/Anchorage"],
];
/** Offered with one tap while the list is empty. */
export const FIRST_CITIES = ["New York", "London", "Tokyo"];

export type City = { name: string; zone: string; /** When it was added: the order of the list. */ added: number };
export const cityId = (name: string) => stableId(`clock/city/${name}`);
export function readCity(data: Record<string, unknown> | null | undefined): City | null {
  if (!data || !isZone(data.zone)) return null;
  return {
    name: typeof data.name === "string" && data.name.trim() ? data.name.trim().slice(0, 60) : cityOfZone(data.zone),
    zone: data.zone,
    added: typeof data.added === "number" && Number.isFinite(data.added) ? data.added : 0,
  };
}
/** "Asia/Tokyo" as Tokyo; for a zone that is not in the list, its last part. */
export const cityOfZone = (zone: string) =>
  CITIES.find(([, known]) => known === zone)?.[0] ?? zone.slice(zone.lastIndexOf("/") + 1).replace(/_/g, " ");

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Cities that match every word, in the member's language, in English or by zone. */
export function findCities(query: string, t: (key: string) => string) {
  const words = plain(query).split(/[\s/_]+/).filter(Boolean);
  return CITIES.map(([name, zone]) => ({ name, zone, title: t(name) }))
    .filter(({ name, zone, title }) => {
      const text = plain(`${title} ${name} ${zone.replace(/[/_]/g, " ")}`);
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}
