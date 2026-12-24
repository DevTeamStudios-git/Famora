import { describe, expect, it } from "vitest";
import { findMentions, insertMention, mentionMatches, mentionQuery, splitMentions } from "@/lib/chat/mentions";

const people = ["Ana", "Ana Lopez", "Élodie", "Ben"].map((name, index) => ({ memberId: String(index), name }));
const named = (text: string) => findMentions(text, people).map((person) => person.name);

describe("mentions", () => {
  it("finds names in any case, at the start, in the middle and before punctuation", () => {
    expect(named("@ben, are you with (@élodie)?")).toEqual(["Élodie", "Ben"]);
  });
  it("prefers the longest name", () => {
    expect(named("Hi @Ana Lopez")).toEqual(["Ana Lopez"]);
    expect(named("Hi @Ana and @Ana Lopez")).toEqual(["Ana", "Ana Lopez"]);
  });
  it("ignores e-mail addresses, longer words and unknown names", () => {
    expect(named("mail me@ben.example, @Benjamin or @Zoe")).toEqual([]);
  });
  it("means everyone with that name", () => {
    const twins = [{ memberId: "1", name: "Sam" }, { memberId: "2", name: "sam" }];
    expect(findMentions("@Sam!", twins)).toHaveLength(2);
  });
  it("cuts a message into parts that add up to it", () => {
    const text = "Hi @Ana Lopez, ask @Ben!";
    const parts = splitMentions(text, people.map((person) => person.name));
    expect(parts.map((part) => part.text).join("")).toBe(text);
    expect(parts.filter((part) => part.mention).map((part) => part.text)).toEqual(["@Ana Lopez", "@Ben"]);
    expect(splitMentions(text, [])).toEqual([{ text, mention: false }]);
  });
  it("offers people while someone types, and puts the name in", () => {
    const text = "Hi @lo there";
    const query = mentionQuery(text, 6)!;
    expect(query).toEqual({ start: 3, query: "lo" });
    expect(mentionMatches(query.query, people).map((person) => person.name)).toEqual(["Ana Lopez"]);
    expect(insertMention(text, 6, query.start, "Ana Lopez")).toEqual({ text: "Hi @Ana Lopez there", cursor: 14 });
    expect(mentionQuery("me@lo", 5)).toBeNull();
    expect(mentionQuery("Hi @ ", 5)).toBeNull();
    expect(mentionQuery("no at", 3)).toBeNull();
  });
});
