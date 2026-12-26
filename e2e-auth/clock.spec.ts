// The Clock in the browser: every part of it, ringing, reloads, two tabs,
// imports and offline use. The offline test needs a production build
// (docs/personal-tools.md says how to run these on this machine).
import { expect, test, type Page } from "@playwright/test";

const PAGE = "/tools/clock";
const MINUTE = 60_000;
test.use({ locale: "en-US", timezoneId: "Europe/Paris", permissions: ["notifications"] });

const open = async (page: Page, tab = "") => {
  await page.goto(`${PAGE}${tab && `#${tab}`}`);
  await expect(page.locator(".c-tabs")).toBeVisible();
};
const part = (page: Page, name: string) => page.getByRole("navigation", { name: "Clock" }).getByRole("button", { name, exact: true }).click();
const ring = (page: Page) => page.locator(".c-ring");
type Row = { id: string; kind: string; data: Record<string, unknown> | null };
/** Reads or changes what this browser saved, the way another device's change would arrive. */
const records = (page: Page, change: Partial<Row>[] | null = null): Promise<Row[]> =>
  page.evaluate(async (edits: Partial<Row>[] | null) => {
    const { name } = (await indexedDB.databases()).find((db) => db.name?.startsWith("famora-tools-"))!;
    const db = await new Promise<IDBDatabase>((done) => { const ask = indexedDB.open(name!); ask.onsuccess = () => done(ask.result); });
    const store = db.transaction("records", "readwrite").objectStore("records");
    for (const edit of edits ?? []) store.put({ tool: "clock", rev: 0, base: null, dirty: 1, editedAt: Date.now(), ...edit });
    const rows = await new Promise<Row[]>((done) => { const ask = store.getAll(); ask.onsuccess = () => done(ask.result); });
    db.close();
    if (edits) new BroadcastChannel(name!).postMessage(0);
    return rows.filter((row) => row.data);
  }, change);
const alarmAt = (at: number, over = {}) => {
  const [hour, minute] = new Date(at).toLocaleTimeString("en-GB", { timeZone: "Europe/Paris" }).split(":").map(Number);
  return { id: crypto.randomUUID(), kind: "alarm", data: { hour, minute, label: "", repeat: "daily", days: [], date: null, on: true, sound: "digital", snooze: 5, vibrate: true, challenge: "none", since: 1, ...over } };
};
/** Makes an alarm due now, without waiting for the next full minute. */
const due = async (page: Page, over: { label?: string; challenge?: string } = {}, count = 1) => {
  await expect.poll(() => desk(page)).toBeTruthy();
  const minute = Math.floor(Date.now() / MINUTE) * MINUTE;
  const alarms = Array.from({ length: count }, (_, i) => alarmAt(minute, { ...over, label: `${over.label ?? "Alarm"}${i ? ` ${i + 1}` : ""}` }));
  // The page may save its own "last look" between these two, so again if need be.
  await expect(async () => {
    await setDesk(page, minute - 1);
    await records(page, alarms);
    await expect(ring(page)).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  return alarms;
};
const meta = (page: Page, set: object | null = null) => page.evaluate(async (value: object | null) => {
  const { name } = (await indexedDB.databases()).find((db) => db.name?.startsWith("famora-tools-"))!;
  const db = await new Promise<IDBDatabase>((done) => { const ask = indexedDB.open(name!); ask.onsuccess = () => done(ask.result); });
  const store = db.transaction("meta", "readwrite").objectStore("meta");
  if (value) store.put(value, "local:clock.desk");
  const result = await new Promise((done) => { const ask = store.get("local:clock.desk"); ask.onsuccess = () => done(ask.result); });
  db.close();
  return result;
}, set);
const desk = (page: Page) => meta(page) as Promise<{ snoozed: Record<string, { until: number }>; ringing: unknown[] } | undefined>;
const setDesk = (page: Page, checked: number) => meta(page, { checked, snoozed: {}, ringing: [], missed: [] });

test.beforeEach(async ({ page }) => {
  await open(page);
  await expect.poll(() => desk(page)).toBeTruthy();
  // Everything earlier tests left has to be here before it can be cleared.
  await expect(page.getByRole("button", { name: "Up to date" })).toBeVisible();
  const rows = await records(page);
  await records(page, rows.filter((row) => ["alarm", "timer", "city", "stopwatch", "sound", "sound-part"].includes(row.kind)).map((row) => ({ ...row, data: null, dirty: 1, editedAt: Date.now() })));
  await setDesk(page, Date.now());
  await page.reload();
  await expect(page.locator(".c-tabs")).toBeVisible();
});

test("shows the time with both faces, a greeting and the zone", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error" && !message.text().includes("WebSocket")) errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.reload();
  await expect(page.getByText("Europe/Paris")).toBeVisible();
  await expect(page.getByText(/^UTC\+0[12]:00$/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening|night)$/ })).toBeVisible();
  await expect(page.locator(".c-analog")).toBeVisible();
  const digits = page.locator(".c-digits");
  const before = await digits.innerText();
  await expect.poll(() => digits.innerText()).not.toBe(before);
  expect(errors).toEqual([]);
});

test("an alarm is made with the keyboard, edited, turned off, deleted and brought back", async ({ page }) => {
  await part(page, "Alarms");
  await page.getByRole("button", { name: "Add alarm" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  const hours = dialog.getByRole("spinbutton", { name: "Hours" });
  await expect(hours).toBeFocused();
  await hours.fill("18");
  await page.keyboard.press("Tab");
  await page.keyboard.type("29");
  await page.keyboard.press("ArrowUp");
  await expect(dialog.getByRole("radio", { name: "PM" })).toBeChecked();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Study");
  await dialog.getByText("Custom", { exact: true }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose at least one day.");
  await dialog.getByRole("button", { name: "Monday" }).click();
  await dialog.getByRole("combobox", { name: "Sound" }).selectOption("Loud");
  await dialog.getByText("15 min", { exact: true }).click();
  await dialog.getByRole("switch", { name: "Solve a sum to stop" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  const [saved] = await records(page).then((rows) => rows.filter((row) => row.kind === "alarm"));
  expect(saved.data).toMatchObject({ hour: 18, minute: 30, label: "Study", repeat: "custom", days: [1], sound: "loud", snooze: 15, challenge: "maths", on: true });

  // The old app made 6:30 of 18:30, and turned a disabled alarm on.
  const toggle = page.getByRole("switch", { name: "6:30 PM, Study" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: /^Edit:.*Study/ }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect((await records(page)).find((row) => row.id === saved.id)!.data).toMatchObject({ hour: 18, minute: 30, on: false });

  await page.getByRole("button", { name: /^Edit:.*Study/ }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(toggle).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(toggle).toBeVisible();
});

test("the alarms someone deleted stay deleted (old bug)", async ({ page }) => {
  await part(page, "Alarms");
  await expect(page.getByText("No alarms yet")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No alarms yet")).toBeVisible();
  await expect(page.locator(".c-alarm")).toHaveCount(0);
});

test("a name is only text (old bug)", async ({ page }) => {
  await part(page, "Alarms");
  await due(page, { label: "<img src=x onerror=x>" });
  await expect(ring(page).getByText("<img src=x onerror=x>")).toBeVisible();
  expect(await page.locator("img[src=x]").count()).toBe(0);
});

test("rings both alarms of a minute, snoozes one, and still rings after a reload", async ({ page }) => {
  const [, second] = await due(page, { label: "Up" }, 2);
  await expect(ring(page).getByText("1 more waiting")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ring(page)).toBeVisible();
  await page.reload();
  await expect(ring(page).getByText("1 more waiting")).toBeVisible();
  await ring(page).getByRole("button", { name: "Snooze 5 min" }).click();
  await expect(ring(page).getByText("1 more waiting")).toBeHidden();
  const { snoozed } = (await desk(page))!;
  expect(Object.values(snoozed)[0].until - Date.now()).toBeGreaterThan(4.8 * MINUTE);
  await ring(page).getByRole("button", { name: "Stop", exact: true }).click();
  await expect(ring(page)).toBeHidden();
  const rows = await records(page);
  expect(rows.find((row) => row.id === second.id)!.data).toEqual(second.data);
  await part(page, "Alarms");
  await expect(page.getByText(/Snoozed until/)).toBeVisible();
});

test("a sum has to be solved, and nothing else stops working (old bug)", async ({ page }) => {
  const [first] = await due(page, { challenge: "maths" });
  await expect(ring(page).getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  const [, a, sign, b] = /(\d+) ([+−×]) (\d+)/.exec(await ring(page).locator(".c-sum-text").innerText())!;
  const answer = sign === "+" ? +a + +b : sign === "×" ? +a * +b : +a - +b;
  const field = ring(page).getByRole("textbox");
  await expect(field).toBeFocused();
  await page.keyboard.type(String(answer + 100));
  await page.keyboard.press("Enter");
  await expect(ring(page).getByText("Not quite. Try again.")).toBeVisible();
  await page.keyboard.type(String(answer));
  await expect(ring(page)).toBeHidden();
  await records(page, [{ ...first, data: null }]); // Or it would be due again as well.
  await due(page, { label: "Next" });
  await expect(ring(page).getByText("Next")).toBeVisible();
});

test("shows a notification, and only one tab makes the noise", async ({ page, context }) => {
  const count = `(() => { window.sounds = 0; const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...all) { if (this.loop) window.sounds++; return start.apply(this, all); }; })()`;
  await context.addInitScript(count);
  await page.reload();
  const second = await context.newPage();
  await open(second);
  await due(page);
  await expect(ring(page)).toBeVisible();
  await expect(ring(second)).toBeVisible();
  const sounds = await Promise.all([page, second].map((each) => each.evaluate(() => (window as unknown as { sounds: number }).sounds)));
  expect(sounds.reduce((sum, n) => sum + n)).toBe(1);
  await ring(second).getByRole("button", { name: "Stop", exact: true }).click();
  await expect(ring(page)).toBeHidden();
});

test("a timer counts through a reload, rings on time and goes back to its length", async ({ page }) => {
  await part(page, "Timer");
  await page.getByRole("button", { name: "5 min", exact: true }).click();
  await page.getByRole("spinbutton", { name: "Minutes" }).fill("0");
  await page.getByRole("spinbutton", { name: "Seconds" }).fill("6");
  await expect(page.getByRole("timer")).toHaveAccessibleName("00:06");
  await page.getByRole("textbox", { name: "Name" }).fill("Tea");
  await page.getByRole("textbox", { name: "Name" }).press("Enter");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("spinbutton", { name: "Minutes" })).toBeDisabled();
  const timer = async () => (await records(page)).find((row) => row.kind === "timer")!.data as { endsAt: number | null; duration: number };
  await expect.poll(async () => (await timer()).endsAt).not.toBeNull();
  const { endsAt } = await timer();
  await page.reload();
  await expect(ring(page)).toBeVisible({ timeout: 10_000 });
  expect(Date.now() - endsAt!).toBeLessThan(1000);
  await expect(ring(page).getByText("Tea")).toBeVisible();
  // Snoozing does not change the length (old bug).
  await ring(page).getByRole("button", { name: /^Snooze 10/ }).click();
  await expect(page.getByRole("timer")).toHaveAccessibleName(/^(10:00|09:5\d)$/);
  expect((await timer()).duration).toBe(6000);
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("status").getByText("Paused")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByRole("timer")).toHaveAccessibleName("00:06");
});

test("the stopwatch keeps running through a reload and marks laps", async ({ page }) => {
  await part(page, "Stopwatch");
  await page.getByRole("button", { name: "Start" }).click();
  for (const wait of [300, 900, 500]) { await page.waitForTimeout(wait); await page.getByRole("button", { name: "Lap", exact: true }).click(); }
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.locator("tr.best")).toContainText("Fastest");
  await expect(page.locator("tr.worst")).toContainText("Slowest");
  await page.reload();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  const text = await page.getByRole("timer").innerText();
  expect(Number(text.split(":")[1])).toBeGreaterThan(1.6);
  await page.waitForTimeout(300);
  expect(await page.getByRole("timer").innerText()).toBe(text);
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByRole("timer")).toHaveText("00:00.00");
});

test("cities are found, added, removed and brought back", async ({ page }) => {
  await part(page, "World");
  await page.getByRole("button", { name: "Tokyo" }).click();
  await expect(page.locator(".c-city")).toContainText(/Tokyo[^]*(7|8) h ahead/);
  await page.getByRole("button", { name: "Add city" }).click();
  await page.getByRole("searchbox").fill("sao");
  await page.getByRole("dialog").getByRole("button", { name: /São Paulo/ }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /São Paulo/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.locator(".c-city")).toHaveCount(2);
  await page.getByRole("button", { name: "Remove Tokyo" }).click();
  await expect(page.locator(".c-city")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".c-city")).toHaveCount(2);
});

/** A tone as a WAV file. */
const wav = (seconds: number, strength: number) => {
  const rate = 8000;
  const file = Buffer.alloc(44 + seconds * rate * 2);
  file.write("RIFF", 0); file.writeUInt32LE(file.length - 8, 4); file.write("WAVEfmt ", 8); file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write("data", 36); file.writeUInt32LE(file.length - 44, 40);
  for (let i = 0; i < seconds * rate; i++) file.writeInt16LE(Math.round(strength * 32767 * Math.sin(i / 3)), 44 + i * 2);
  return file;
};
/** Listens in on what the page plays: how long, how strong and how loud. */
const listenIn = (page: Page) => page.evaluate(() => {
  const heard: { seconds: number; peak: number; gain: number }[] = [];
  (window as unknown as { heard: typeof heard }).heard = heard;
  let gain = 0;
  const createGain = AudioContext.prototype.createGain;
  let node: GainNode;
  AudioContext.prototype.createGain = function () { return (node = createGain.call(this)); };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...all) {
    gain = node?.gain.value ?? 0;
    if (this.loop) heard.push({ seconds: this.buffer!.duration, peak: this.buffer!.getChannelData(0).reduce((max, value) => Math.max(max, Math.abs(value)), 0), gain });
    return start.apply(this, all);
  };
});
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: { seconds: number; peak: number; gain: number }[] }).heard);

test("own sounds are taken in, ring, can be renamed and deleted; the volume is a setting", async ({ page }) => {
  await part(page, "More");
  await listenIn(page);
  const sounds = page.getByRole("region", { name: "Alarm sound" });
  const volume = sounds.getByRole("slider", { name: "Alarm volume" });
  // Left over from a run that was stopped.
  const reset = sounds.getByRole("button", { name: /Reset/ });
  if (await reset.isVisible()) await reset.click();
  await expect(volume).toHaveValue("80");
  await volume.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(volume).toHaveValue("100");
  await expect(sounds.getByRole("combobox").locator("option")).toHaveCount(12);
  await sounds.getByRole("combobox").selectOption("Siren");
  await expect.poll(() => heard(page)).toHaveLength(1);
  expect((await heard(page))[0].gain).toBe(1);

  const file = sounds.locator("input[type=file]");
  await file.setInputFiles({ name: "notes.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("no sound") });
  await expect(page.getByText("This file is not a sound Famora can read.")).toBeVisible();
  await file.setInputFiles({ name: "silence.wav", mimeType: "audio/wav", buffer: wav(2, 0) });
  await expect(page.getByText("There is no sound in this file.")).toBeVisible();
  await file.setInputFiles({ name: "Morning_<b>song</b>.wav", mimeType: "audio/wav", buffer: wav(40, 0.05) });
  await expect(page.getByText("Sound added. Only its first 30 seconds are used.")).toBeVisible();
  const name = sounds.getByRole("textbox", { name: "Name" });
  await expect(name).toHaveValue("Morning <b>song</b>");
  await name.fill("Sunny");
  await page.keyboard.press("Enter");
  await sounds.getByRole("combobox").selectOption("Sunny");
  await expect.poll(async () => (await heard(page)).length).toBe(2);
  const own = (await heard(page))[1];
  expect(own.seconds).toBeCloseTo(30, 1);
  expect(own.peak).toBeGreaterThan(0.6);

  // From the server, in a browser that has never seen it, a new alarm rings with it.
  await expect(page.getByRole("button", { name: "Up to date" })).toBeVisible({ timeout: 15_000 });
  const sound = (await records(page)).find((row) => row.kind === "sound")!;
  expect((sound.data as { parts: string[] }).parts).toHaveLength(8);
  const other = await (await page.context().browser()!.newContext({ storageState: await page.context().storageState() })).newPage();
  await open(other);
  await expect(other.getByRole("button", { name: "Up to date" })).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => desk(other)).toBeTruthy();
  await listenIn(other);
  await expect.poll(async () => (await records(other)).filter((row) => row.kind === "sound-part").length, { timeout: 20_000 }).toBe(8);
  await due(other, { label: "Mine", sound: `own:${sound.id}` } as never);
  await expect.poll(() => heard(other)).toHaveLength(1);
  expect((await heard(other))[0].seconds).toBeCloseTo(30, 1);
  await other.context().close();
  await records(page, (await records(page)).filter((row) => row.kind === "alarm").map((row) => ({ ...row, data: null })));

  // Deleted while a setting still names it: the first sound takes its place.
  if (await ring(page).isVisible()) await ring(page).getByRole("button", { name: "Stop" }).click();
  await sounds.getByRole("button", { name: "Delete: Sunny" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(sounds.getByRole("combobox")).toHaveValue("digital");
  expect((await records(page)).filter((row) => row.kind.startsWith("sound"))).toEqual([]);
  await reset.click();
  await expect(volume).toHaveValue("80");
});

test("brings over the old app once, and refuses rubbish", async ({ page }) => {
  await part(page, "More");
  const box = page.getByRole("textbox", { name: "What is in the file" });
  await box.fill("{oops");
  await page.getByRole("button", { name: "Read the pasted text" }).click();
  await expect(page.getByText("This is not data from the old Clock app.")).toBeVisible();
  // The export script itself, on a page with the old app's data.
  const script = await page.evaluate(async () => {
    let copied = "";
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void (copied = text) } });
    [...document.querySelectorAll("button")].find((button) => button.textContent === "Copy script")!.click();
    return copied;
  });
  const old = await page.context().newPage();
  await old.route("http://old-clock.test/", (route) => route.fulfill({ contentType: "text/html", body: "<title>Old</title>" }));
  await old.goto("http://old-clock.test/");
  await old.evaluate(() => {
    localStorage.setItem("clk_cfg", JSON.stringify({ format24h: true, theme: "dark", defaultSnooze: 5, challenge: false, vibration: true }));
    localStorage.setItem("clk_alarms", JSON.stringify([
      { id: "a1", h24: 7, min: 0, label: "Wake Up", repeat: "weekdays", days: [], sound: "digital", snooze: 10, vib: true, on: true },
      { id: "al_9", h24: 18, min: 30, label: "<b>Gym</b>", repeat: "custom", days: [1, 3], sound: "classic", snooze: 20, vib: false, on: true },
    ]));
    localStorage.setItem("clk_world", JSON.stringify(["Asia/Tokyo", "Europe/London"]));
  });
  const download = old.waitForEvent("download");
  await old.evaluate(script);
  const file = await (await download).path();
  await old.close();
  for (const added of [3, 0]) {
    await page.locator("input[type=file][accept*=json]").setInputFiles(file);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Alarms: 1. Cities: 2. Unchanged examples left out: 1.");
    await dialog.getByRole("button", { name: "Bring over" }).click();
    await expect(page.getByText(`Added: ${added}`)).toBeVisible();
  }
  await part(page, "Alarms");
  await expect(page.locator(".c-alarm")).toHaveCount(1);
  await expect(page.locator(".c-alarm")).toContainText("18:30");
  await expect(page.locator(".c-alarm")).toContainText("<b>Gym</b>");
  await part(page, "More");
  await page.locator(".c-more").getByText("Automatic", { exact: true }).click();
});

test("everything fits from 320px to 4K, is easy to hit and is a real control", async ({ page }) => {
  await records(page, [alarmAt(Date.now() + 90 * MINUTE, { label: "W".repeat(30), repeat: "custom", days: [0, 1, 2, 3, 4, 5, 6] })]);
  await part(page, "World");
  await page.getByRole("button", { name: "New York" }).click();
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 800], [3840, 2160]]) {
    await page.setViewportSize({ width, height });
    for (const tab of ["Clock", "Alarms", "Timer", "Stopwatch", "World", "More", "editor"]) {
      if (tab === "editor") { await part(page, "Alarms"); await page.getByRole("button", { name: "Add alarm" }).click(); }
      else await part(page, tab);
      await page.waitForTimeout(80);
      const problems = await page.evaluate(() => {
        const wide = [...document.querySelectorAll<HTMLElement>(".t-main, .t-dialog")].filter((box) => box.scrollWidth > box.clientWidth + 1).map((box) => `${box.className} scrolls sideways: ${box.scrollWidth} > ${box.clientWidth}`);
        const small = [...document.querySelectorAll<HTMLElement>(".suite :is(button, select, a, label:has(input[type=radio]), input[type=search])")]
          .map((element) => [element, element.getBoundingClientRect()] as const)
          .filter(([element, box]) => element.offsetWidth && box.width && (element.offsetWidth < 43.5 || element.offsetHeight < 43.5))
          .map(([element]) => `${element.outerHTML.slice(0, 80)} ${element.offsetWidth}x${element.offsetHeight}`);
        const fake = [...document.querySelectorAll(".suite :is(div, span)[onclick]")].map((element) => element.outerHTML.slice(0, 60));
        return [...wide, ...small, ...fake];
      });
      expect(problems, `${tab} at ${width}px`).toEqual([]);
    }
    await page.keyboard.press("Escape");
  }
});

test("animations can be switched off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await due(page);
  await expect(ring(page)).toBeVisible();
  expect(await page.evaluate(() => [...document.querySelectorAll(".suite *")].filter((e) => { const s = getComputedStyle(e); return s.animationName !== "none" && parseFloat(s.animationDuration) > 0.02 && s.animationIterationCount === "infinite"; }).length)).toBe(0);
});

test("opens, saves and rings without a connection", async ({ page }) => {
  await page.waitForTimeout(3000);
  test.skip(!(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()) !== undefined)), "Needs a production build.");
  await expect.poll(() => page.evaluate(async (path) => Boolean(await caches.match(path)), PAGE), { timeout: 20_000 }).toBe(true);
  await page.context().setOffline(true);
  const failed: string[] = [];
  page.on("requestfailed", (request) => { if (request.url().includes("/_next/static/")) failed.push(request.url()); });
  await page.reload();
  await part(page, "Timer");
  await page.getByRole("spinbutton", { name: "Minutes" }).fill("0");
  await page.getByRole("spinbutton", { name: "Seconds" }).fill("4");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(ring(page)).toBeVisible({ timeout: 8000 });
  await expect.poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration())!.getNotifications()).length)).toBe(1);
  await ring(page).getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration())!.getNotifications()).length)).toBe(0);
  expect(failed).toEqual([]);
  await page.context().setOffline(false);
});
