import { isOwnSound, PATTERNS, renderPattern, VIBRATION, type BuiltInSound, type OwnSound, type Sound } from "@/lib/tools/clock";

/**
 * Making itself heard from a browser tab. Each part can be refused by the
 * browser, and says so, because a silent alarm must not look like a loud one.
 */
const RATE = 22050;
export const renderSound = (sound: BuiltInSound, rate = RATE) => renderPattern(PATTERNS[sound], rate);
/** What a percentage is for the ear: half the slider sounds about half as loud. */
export const loudness = (percent: number) => (percent / 100) ** 1.7;

export class Ringer {
  private audio: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private buzz: ReturnType<typeof setInterval> | undefined;
  private turn = 0;

  /** `load` finds a sound of the member, or null when this device does not have it. */
  constructor(private load: (sound: OwnSound) => Promise<Float32Array<ArrayBuffer> | null> = async () => null) {}

  /**
   * Browsers only let a page make noise after a tap or a key. Call this from
   * one, for instance when an alarm is saved. False when sound is still blocked.
   */
  async unlock(): Promise<boolean> {
    try {
      this.audio ??= new AudioContext();
      // Without a tap this promise never settles, so do not wait for it for long.
      if (this.audio.state !== "running")
        await Promise.race([this.audio.resume(), new Promise((done) => setTimeout(done, 500))]);
      return this.audio.state === "running";
    } catch {
      return false;
    }
  }

  /** Rings until `stop`. Tells whether it can be heard. */
  async start(sound: Sound, { volume = 1, vibrate = true } = {}): Promise<boolean> {
    this.stop();
    if (vibrate && typeof navigator.vibrate === "function") {
      // A pattern only plays once.
      const again = () => navigator.vibrate(VIBRATION.slice(1));
      again();
      this.buzz = setInterval(again, VIBRATION.reduce((sum, ms) => sum + ms));
    }
    const { turn } = this;
    let samples: Float32Array<ArrayBuffer> | null = null;
    if (isOwnSound(sound)) {
      // Now, while the browser still counts the tap.
      void this.unlock();
      samples = await this.load(sound).catch(() => null);
      if (turn !== this.turn) return true;
    }
    samples ??= renderSound(isOwnSound(sound) ? "digital" : sound);
    try {
      this.audio ??= new AudioContext();
      const buffer = this.audio.createBuffer(1, samples.length, RATE);
      buffer.copyToChannel(samples, 0);
      const gain = this.audio.createGain();
      gain.gain.value = volume;
      const source = this.audio.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain).connect(this.audio.destination);
      source.start();
      this.source = source;
    } catch {
      return false;
    }
    // Even when blocked now, it is heard as soon as the page is touched and unlocked.
    return this.unlock();
  }

  stop() {
    this.turn++;
    clearInterval(this.buzz);
    if (this.buzz !== undefined) navigator.vibrate?.(0);
    this.buzz = undefined;
    this.source?.stop();
    this.source?.disconnect();
    this.source = null;
  }
}

export type NoticeResult = "shown" | "denied" | "unsupported";
/**
 * A notification that stays until it is answered. On Android a page may only
 * show one through its service worker; `new Notification` throws there.
 */
export async function showNotice(title: string, options: { body: string; tag: string }): Promise<NoticeResult> {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission !== "granted") return "denied";
  const all: NotificationOptions = { ...options, requireInteraction: true, icon: "/famora-logo.png", data: { url: "/tools/clock" } };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) {
      await registration.showNotification(title, all);
      return "shown";
    }
    new Notification(title, all);
    return "shown";
  } catch {
    return "unsupported";
  }
}
export async function closeNotice(tag: string) {
  const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  for (const notice of (await registration?.getNotifications?.({ tag }).catch(() => [])) ?? []) notice.close();
}
