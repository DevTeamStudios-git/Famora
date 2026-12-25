export const TABS = ["clock", "alarms", "timer", "stopwatch", "world", "more"] as const;
export type Tab = (typeof TABS)[number];
export const tabOf = (hash: string) => TABS.find((tab) => `#${tab}` === hash) ?? "clock";
export const watchHash = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
/** The open part is in the address, so a reload stays there and Back leaves the tool. */
export const openTab = (tab: Tab) => {
  // Not history.state: Next.js would take that for its own change, and undo it later.
  history.replaceState(null, "", `#${tab}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
};
