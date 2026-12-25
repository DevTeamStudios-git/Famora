import type { FeatureKey } from "@/lib/realtime/registry";
import { CALCULATOR_SETTINGS } from "@/lib/tools/calculator/settings";
import { NOTEBOOK_SETTINGS } from "@/lib/notes/settings";
import { CLOCK_SETTINGS } from "@/lib/tools/clock-settings";
import { SUITE_SETTINGS, type SettingDefs } from "@/lib/tools/settings";

/**
 * The personal tools. `ready: false` keeps a tool out of the Tools page and
 * its address closed until it is finished.
 */
export const TOOL_APPS = [
  { key: "calculator", title: "Calculator", path: "/tools/calculator", feature: "calculator", ready: true },
  { key: "clock", title: "Clock", path: "/tools/clock", feature: "clock", ready: true },
] as const satisfies readonly { key: string; title: string; path: string; feature: FeatureKey; ready: boolean }[];

export const TOOL_SETTINGS_PATH = "/tools/settings";
/** Pages the service worker keeps for offline use; the same list is in public/sw.js. */
export const OFFLINE_PATHS: readonly string[] = [...TOOL_APPS.map((tool) => tool.path), TOOL_SETTINGS_PATH, "/notebook", "/notebook/personal"];

/** Every setting on the settings page. A tool adds its own group here. */
export const SETTING_GROUPS: readonly { title: string; defs: SettingDefs }[] = [
  { title: "All tools", defs: SUITE_SETTINGS },
  { title: "Calculator", defs: CALCULATOR_SETTINGS },
  { title: "Notebook", defs: NOTEBOOK_SETTINGS },
  { title: "Clock", defs: CLOCK_SETTINGS },
];
