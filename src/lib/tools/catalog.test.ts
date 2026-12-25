import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LOCALE_CODES } from "@/lib/i18n/config";
import { FEATURE_KEYS_LIST } from "@/lib/realtime/registry";
import { OFFLINE_PATHS, SETTING_GROUPS, TOOL_APPS } from "@/lib/tools/catalog";
import { LOCAL_PATHS } from "@/lib/tools/paths";
import { SECTIONS, readSetting } from "@/lib/tools/settings";

const messages = Object.fromEntries(
  LOCALE_CODES.map((code) => [code, JSON.parse(readFileSync(`src/lib/i18n/messages/${code}.json`, "utf8")) as Record<string, string>]),
);

describe("the tool catalog", () => {
  // Labels in a table are out of reach for scripts/i18n-missing.mjs.
  it("has every word of the settings in every language", () => {
    const words = [
      ...SECTIONS,
      ...TOOL_APPS.map((tool) => tool.title),
      ...SETTING_GROUPS.flatMap(({ title, defs }) => [title, ...Object.values(defs).flatMap((def) => [
        def.label, def.section, ...(def.hint ? [def.hint] : []),
        ...("options" in def ? def.options : "presets" in def ? def.presets : []).map(([, label]) => label),
      ])]),
    ];
    for (const code of LOCALE_CODES) expect(words.filter((word) => !messages[code][word]), code).toEqual([]);
  });
  it("gives every setting a valid default and its own key", () => {
    const keys = SETTING_GROUPS.flatMap(({ defs }) => Object.keys(defs));
    expect(new Set(keys).size).toBe(keys.length);
    for (const { defs } of SETTING_GROUPS) for (const [key, def] of Object.entries(defs)) expect(readSetting(def, def.default), key).toBe(def.default);
  });
  it("can be switched off for a family", () => {
    for (const tool of TOOL_APPS) expect(FEATURE_KEYS_LIST).toContain(tool.feature);
  });
  it("lists the same offline pages as the service worker", () => {
    const worker = readFileSync("public/sw.js", "utf8");
    expect(JSON.parse(/TOOL_PATHS = (\[.*?\])/.exec(worker)![1])).toEqual(OFFLINE_PATHS);
    expect(LOCAL_PATHS).toEqual(OFFLINE_PATHS);
  });
});
