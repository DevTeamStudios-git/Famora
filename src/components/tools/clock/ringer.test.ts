import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loudness, renderSound, Ringer, showNotice } from "@/components/tools/clock/ringer";
import { SOUNDS } from "@/lib/tools/clock";

const sources: { loop: boolean; start: () => void; stop: () => void }[] = [];
function fakeAudio(allowed: boolean) {
  return class {
    state = "suspended";
    destination = {};
    resume = () => (allowed ? Promise.resolve(void (this.state = "running")) : new Promise(() => {}));
    createBuffer: (...size: number[]) => { copyToChannel: () => void } = () => ({ copyToChannel: vi.fn() });
    createGain = () => ({ gain: { value: 0 }, connect: vi.fn() });
    createBufferSource = () => {
      const source = { loop: false, start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), connect: (next: unknown) => next };
      sources.push(source);
      return source;
    };
  };
}
const vibrate = vi.fn((pattern: unknown) => !!pattern);
beforeEach(() => {
  vi.useFakeTimers();
  sources.length = 0;
  vibrate.mockClear();
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ringing in a browser", () => {
  it("makes a sound that can be heard", () => {
    for (const sound of SOUNDS) {
      const samples = renderSound(sound, 8000);
      expect(Math.max(...samples)).toBeGreaterThan(0.4);
      expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(1);
    }
  });
  // Old bug: the browser blocked the sound, and nobody was told.
  it("tells when the browser keeps it quiet", async () => {
    vi.stubGlobal("AudioContext", fakeAudio(false));
    const heard = new Ringer().start("loud");
    await vi.advanceTimersByTimeAsync(600);
    expect(await heard).toBe(false);
    vi.stubGlobal("AudioContext", fakeAudio(true));
    expect(await new Ringer().start("loud")).toBe(true);
    expect(sources.at(-1)).toMatchObject({ loop: true });
  });
  it("plays a sound of the member, and a built-in one when it is not here", async () => {
    const played: number[] = [];
    vi.stubGlobal("AudioContext", class extends fakeAudio(true) {
      createBuffer = (...size: number[]) => { played.push(size[1]); return { copyToChannel: vi.fn() }; };
    } as never);
    const own = "own:0f0e0d0c-0b0a-4908-8706-050403020100";
    expect(await new Ringer(async () => new Float32Array(1234)).start(own)).toBe(true);
    await new Ringer(async () => null).start(own);
    await new Ringer(async () => { throw new Error("no storage"); }).start(own);
    const digital = renderSound("digital").length;
    expect(played).toEqual([1234, digital, digital]);
  });
  it("does not start any more when it was stopped while the sound loaded", async () => {
    vi.stubGlobal("AudioContext", fakeAudio(true));
    let ready: (samples: Float32Array<ArrayBuffer>) => void = () => {};
    const ringer = new Ringer(() => new Promise((done) => { ready = done; }));
    const heard = ringer.start("own:0f0e0d0c-0b0a-4908-8706-050403020100");
    ringer.stop();
    ready(new Float32Array(100));
    await heard;
    expect(sources).toHaveLength(0);
  });
  it("turns a percentage into loudness", () => {
    expect(loudness(100)).toBe(1);
    expect(loudness(50)).toBeGreaterThan(0.25);
    expect(loudness(10)).toBeGreaterThan(0.01);
    expect(loudness(10)).toBeLessThan(0.05);
  });
  it("still buzzes where there is no sound at all", async () => {
    vi.stubGlobal("AudioContext", undefined);
    expect(await new Ringer().start("loud")).toBe(false);
    expect(vibrate).toHaveBeenCalled();
  });
  // Old bug: it vibrated once.
  it("vibrates until it is stopped", async () => {
    vi.stubGlobal("AudioContext", fakeAudio(true));
    const ringer = new Ringer();
    await ringer.start("digital");
    vi.advanceTimersByTime(60_000);
    expect(vibrate.mock.calls.length).toBeGreaterThan(20);
    ringer.stop();
    expect(vibrate).toHaveBeenLastCalledWith(0);
    expect(sources[0].stop).toHaveBeenCalled();
    const calls = vibrate.mock.calls.length;
    vi.advanceTimersByTime(60_000);
    expect(vibrate.mock.calls).toHaveLength(calls);
    vibrate.mockClear();
    await ringer.start("digital", { vibrate: false });
    ringer.stop();
    expect(vibrate).not.toHaveBeenCalled();
  });
});

describe("a notification", () => {
  const notice = () => showNotice("Wake up", { body: "07:00", tag: "a" });
  // Old bug: `new Notification` throws on Chrome for Android.
  it("goes through the service worker where a page may not show one itself", async () => {
    vi.stubGlobal("Notification", Object.assign(class { constructor() { throw new TypeError("Illegal constructor"); } }, { permission: "granted" }));
    const showNotification = vi.fn(async () => {});
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ active: {}, showNotification }) } });
    expect(await notice()).toBe("shown");
    expect(showNotification).toHaveBeenCalledWith("Wake up", expect.objectContaining({ body: "07:00", tag: "a", requireInteraction: true }));
    vi.stubGlobal("navigator", {});
    expect(await notice()).toBe("unsupported");
  });
  it("says when it is not allowed or not possible", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    expect(await notice()).toBe("denied");
    vi.stubGlobal("Notification", undefined);
    expect(await notice()).toBe("unsupported");
  });
});
