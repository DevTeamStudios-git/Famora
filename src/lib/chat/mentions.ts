// @mentions: a message is plain text with "@Name" in it. Copied to the Android
// app by scripts/shared-mobile.mjs, so it imports nothing.

export type Mentionable = { memberId: string; name: string };
type Part = { text: string; mention: boolean };

const WORD = /[\p{L}\p{N}_]/u;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The name written at `at`, just after an "@", or null. Longest first: "@Ana Lopez" is not Ana. */
function nameAt(text: string, at: number, names: string[]) {
  if (at > 1 && WORD.test(text[at - 2])) return null;
  for (const name of names) {
    if (!same(text.slice(at, at + name.length), name)) continue;
    const next = text[at + name.length];
    if (!next || !WORD.test(next)) return name;
  }
  return null;
}
const longestFirst = (names: string[]) => names.filter(Boolean).sort((a, b) => b.length - a.length);

/** Cuts a message into plain text and the names it mentions. */
export function splitMentions(text: string, names: string[]): Part[] {
  const sorted = longestFirst([...new Set(names)]);
  const parts: Part[] = [];
  let plain = 0;
  for (let i = text.indexOf("@"); sorted.length && i >= 0; i = text.indexOf("@", i + 1)) {
    const name = nameAt(text, i + 1, sorted);
    if (!name) continue;
    if (i > plain) parts.push({ text: text.slice(plain, i), mention: false });
    plain = i + 1 + name.length;
    parts.push({ text: text.slice(i, plain), mention: true });
    i = plain - 1;
  }
  if (plain < text.length) parts.push({ text: text.slice(plain), mention: false });
  return parts;
}

/** Who a message names. Two people with the same name are both meant. */
export function findMentions<T extends Mentionable>(text: string, people: T[]): T[] {
  const named = splitMentions(text, people.map((person) => person.name)).filter((part) => part.mention);
  return people.filter((person) => named.some((part) => same(part.text.slice(1), person.name)));
}

/** What is being typed after an "@" that ends at the cursor, or null. */
export function mentionQuery(text: string, cursor: number): { start: number; query: string } | null {
  const start = text.lastIndexOf("@", cursor - 1);
  if (start < 0 || (start > 0 && WORD.test(text[start - 1]))) return null;
  const query = text.slice(start + 1, cursor);
  return query.length > 40 || query.includes("\n") || query.startsWith(" ") ? null : { start, query };
}

/** People whose name, or one of its words, starts with what was typed. */
export function mentionMatches<T extends Mentionable>(query: string, people: T[], limit = 5): T[] {
  const typed = query.toLowerCase();
  return people
    .filter(({ name }) => {
      const lower = name.toLowerCase();
      return lower !== typed.trimEnd() && (lower.startsWith(typed) || lower.split(/\s+/).some((word) => word.startsWith(typed)));
    })
    .slice(0, limit);
}

/** Puts the chosen name in place of what was typed. */
export function insertMention(text: string, cursor: number, start: number, name: string) {
  const before = `${text.slice(0, start)}@${name} `;
  return { text: before + text.slice(cursor).replace(/^ /, ""), cursor: before.length };
}
