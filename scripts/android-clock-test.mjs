// Lets alarms and timers really ring on an emulator: locked, asleep, offline,
// after a restart that nobody unlocked, and after an update. Needs a debug APK
// (node scripts/android-apk.mjs --debug) and changes the emulator's lock, time
// zone and settings, so it refuses anything that is not an emulator. Start one
// with -read-only to keep nothing of it.
//   node scripts/android-clock-test.mjs [scenario …]
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Android", "Sdk")]
  .find((candidate) => candidate && existsSync(path.join(candidate, "platform-tools")));
if (!sdk) throw new Error("Android SDK not found. Set ANDROID_HOME.");
const adb = path.join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
const serial = process.env.FAMORA_ANDROID_SERIAL || "emulator-5554";
if (!serial.startsWith("emulator-")) throw new Error("Only for an emulator: this changes the screen lock.");
const APK = path.join(root, "mobile/android/app/build/outputs/apk/debug/app-debug.apk");
const APP = "com.famora.mobile";
const SHOTS = path.join(root, "test-results");
const PIN = "1397";
const MINUTE = 60_000;

function run(args, encoding = "utf8") {
  const result = spawnSync(adb, ["-s", serial, ...args], { encoding, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
  if (result.error) throw result.error;
  return result.stdout;
}
const shell = (command) => run(["shell", command]).trim();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, test, ms = 20_000, every = 250) {
  const end = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found) return found;
    if (Date.now() > end) throw new Error(`Waited too long: ${what}`);
    await sleep(every);
  }
}
const check = (what, ok, detail = "") => {
  if (!ok) throw new Error(`${what} ${detail}`);
  console.log(`  ok  ${what}${detail ? ` (${detail})` : ""}`);
};
const clock = () => Number(shell("date +%s%3N"));

function state(records) {
  const extra = records ? ` --es records ${Buffer.from(JSON.stringify(records)).toString("base64")}` : "";
  const answer = shell(`am broadcast --receiver-foreground --include-stopped-packages -n ${APP}/.ClockTestReceiver${extra}`);
  const data = /data="([^]*)"\s*$/.exec(answer)?.[1];
  if (!data) throw new Error(`No answer from the app: ${answer}`);
  return JSON.parse(data);
}
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** An alarm at the wall time of `at`, in the phone's own zone. */
function alarm(n, at, over = {}) {
  const [hour, minute] = shell(`date -d @${Math.floor(at / 1000)} '+%H %M'`).split(" ").map(Number);
  return { id: id(n), kind: "alarm", data: { hour, minute, label: `Alarm ${n}`, repeat: "daily", days: [], date: null, on: true, sound: "digital", snooze: 5, vibrate: true, challenge: "none", since: 0, ...over } };
}
const timer = (n, endsAt, over = {}) => ({
  id: id(n), kind: "timer", data: { name: `Timer ${n}`, duration: 25 * MINUTE, endsAt, left: null, span: 25 * MINUTE, snooze: 5, sound: "gentle", vibrate: true, device: "test-device", ...over },
});
/** Nothing to do before the first unlock: the records cannot be read then. */
function clear() {
  const { rows } = state();
  if (rows) state(rows.map(({ id, kind }) => ({ id, kind, data: null })));
}
/** Sets alarms and makes sure the slow emulator did so in time. */
function plan(at, records) {
  const all = state(records).plan;
  const next = all.filter((row) => row.at === at);
  if (next.length !== records.filter((row) => row.data.device !== "another-device").length) throw new Error(`Not planned for ${at}, it is ${clock()}: ${JSON.stringify(all)}`);
}
/** The start of the next minute that is at least `ms` away. */
const nextMinute = (ms) => Math.ceil((clock() + ms) / MINUTE) * MINUTE;

const lock = () => shell("input keyevent KEYCODE_SLEEP; sleep 1; cmd activity kill-all >/dev/null 2>&1; am kill com.famora.mobile");
/** Types the PIN like a person, again when a slow emulator missed it. */
const unlock = () => until("the PIN to be taken", () => {
  shell(`input keyevent KEYCODE_WAKEUP; sleep 1; input swipe 540 1900 540 500 200; sleep 3; input text ${PIN}; input keyevent KEYCODE_ENTER; sleep 3`);
  return !locked() && /RUNNING_UNLOCKED/.test(shell("dumpsys user"));
}, 90_000);
const awake = () => /mWakefulness=Awake/.test(shell("dumpsys power"));
const front = () => /topResumedActivity=.*ClockRingActivity|ResumedActivity:.*ClockRingActivity/.test(shell("dumpsys activity activities"));
const locked = () => /mDreamingLockscreen=true|isKeyguardShowing=true|mKeyguardShowing=true/.test(shell("dumpsys window")) || /deviceLocked=1/.test(shell("dumpsys trust"));
const audible = () => /usage=USAGE_ALARM[^\n]*state:started|state:started[^\n]*USAGE_ALARM/.test(shell("dumpsys audio"));
const buzzing = () => !/mCurrentVibration: null|CurrentVibration:\s*null/i.test(shell("dumpsys vibrator_manager"));
function shot(name) {
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(path.join(SHOTS, `clock-${name}.png`), run(["exec-out", "screencap", "-p"], "buffer"));
}
/** Where a button really is on the screen, over the lock screen or not. */
const button = (text) => until(`a button "${text}"`, () => {
  const screen = run(["exec-out", "uiautomator dump /dev/tty"]);
  const find = (name) => new RegExp(`(?:text|content-desc)="${name}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(screen);
  // A busy emulator complains about its own parts, right over the app.
  if (/text="[^"]* isn['’&#39;]+t responding"/.test(screen)) press(find("Wait"));
  return find(text);
}, 60_000);
function press(found) {
  const [left, top, right, bottom] = found.slice(1).map(Number);
  shell(`input tap ${(left + right) >> 1} ${(top + bottom) >> 1}`);
}
const tap = async (text) => press(await button(text));
/** Waits for `at` and tells how late it rang, by the phone's own clock. */
async function rings(at, count = 1) {
  // Nothing may touch the app until then: starting it from nothing is part of the test.
  await sleep(Math.max(0, at - clock() + 1000));
  await until("ringing", () => state().ringing.length >= count, 30_000);
  // By Android's own log: looking from outside takes seconds on a busy computer.
  const started = Number(/^\s*([\d.]+).*Background started FGS: Allowed.*ClockRingService/m.exec(shell("logcat -d -v epoch | grep '[B]ackground started FGS' | grep ClockRingService | tail -1"))?.[1]) * 1000;
  check("rings in time", started >= at - 50 && started - at < 5000, `${Math.round(started - at)} ms after its time`);
  await until("sound", audible, 8000);
  console.log("  ok  the alarm sound plays");
}

const scenarios = {
  async locked() {
    lock();
    // Before the alarm is set: Android does not go to sleep this deeply shortly before one.
    let said = "";
    await until("deep battery saving", () => {
      said = shell("input keyevent KEYCODE_SLEEP; dumpsys battery unplug; dumpsys deviceidle force-idle; dumpsys deviceidle get deep");
      return said.endsWith("\nIDLE");
    }, 30_000, 2000).catch(() => { throw new Error(said); });
    check("deep in battery saving, asleep and locked", !awake() && locked());
    const at = nextMinute(30_000);
    plan(at, [alarm(1, at), alarm(2, at, { sound: "loud" })]);
    shell(`am kill ${APP}`);
    await rings(at, 2);
    check("both alarms of this minute are there", state().ringing.length === 2);
    await until("the ring screen over the lock screen", () => awake() && front());
    check("the ring screen is on, over the lock screen", locked());
    check("it vibrates", buzzing());
    await button("Stop");
    shot("locked");
    await tap("Snooze 5 min");
    const after = await until("the second alarm", () => { const now = state(); return now.ringing.length === 1 && now; });
    const snoozed = Object.values(after.snoozed);
    check("snoozed for five minutes, and the alarm is as it was", snoozed.length === 1 && Math.abs(snoozed[0].until - clock() - 5 * MINUTE) < 8000 && after.rows.every((row) => row.dirty === 0));
    await tap("Stop");
    await until("silence", () => !state().ringing.length && !audible());
    check("quiet, and the phone is still locked", locked());
    shell("dumpsys deviceidle unforce; dumpsys battery reset");
  },
  async timer() {
    const at = clock() + 30_000;
    plan(at, [timer(1, at), timer(2, at + 1000, { device: "another-device" })]);
    lock();
    await rings(at);
    check("only the timer started here", state().ringing.length === 1);
    await until("the ring screen", front);
    await button("Stop");
    shot("timer");
    await tap("Stop");
    const row = await until("the timer to be ready again", () => state().rows.find((row) => row.id === id(1) && row.data.endsAt === null));
    check("back to its own length, and waiting to be synced", row.data.duration === 25 * MINUTE && row.data.span === 25 * MINUTE && row.dirty === 1 && row.base !== null);
  },
  async sum() {
    const minute = nextMinute(30_000);
    plan(minute, [alarm(1, minute, { challenge: "maths" })]);
    lock();
    await rings(minute);
    await until("the ring screen", front);
    await button("7");
    shot("sum");
    const screen = run(["exec-out", "uiautomator dump /dev/tty"]);
    check("no way around it", !/text="Stop"/.test(screen));
    const [, a, sign, b] = /text="(\d+) ([+−×]) (\d+) = \?"/.exec(screen);
    const answer = String(sign === "+" ? +a + +b : sign === "×" ? +a * +b : +a - +b);
    const wrong = String((Number(answer) + 1) % 10 ** answer.length).padStart(answer.length, "0");
    for (const digit of wrong) await tap(digit);
    check("a wrong answer does not stop it", state().ringing.length === 1);
    for (const digit of answer) await tap(digit);
    await until("silence", () => !state().ringing.length);
    console.log("  ok  the right answer does");
    const at = clock() + 20_000;
    plan(at, [timer(3, at)]);
    await rings(at);
    clear();
    await until("silence", () => !state().ringing.length && !audible());
    console.log("  ok  deleting what rings stops it");
  },
  async restart() {
    const at = nextMinute(150_000);
    plan(at, [alarm(1, at)]);
    console.log("  restarting…");
    run(["reboot"]);
    await sleep(8000);
    run(["wait-for-device"]);
    await until("the phone to start", () => shell("getprop sys.boot_completed") === "1", 200_000, 1500);
    const now = await until("the app to answer", () => { try { return state(); } catch { return null; } }, 60_000, 1000);
    check("nobody unlocked it", now.unlocked === false);
    check("the alarm is planned again", now.plan[0]?.at === at, `${Math.round((at - clock()) / 1000)} s before its time`);
    shell("input keyevent KEYCODE_SLEEP");
    await rings(at);
    await until("the ring screen", () => awake() && front());
    await button("Stop");
    shot("restart");
    await tap("Stop");
    await until("silence", () => !state().ringing.length);
    await unlock();
    await until("the app after unlocking", () => state().unlocked, 30_000);
    shell(`am start -n ${APP}/.MainActivity`);
    await sleep(6000);
    check("the app itself opens after such a start", shell(`pidof ${APP}`) !== "" && !/FATAL EXCEPTION/.test(shell("logcat -d -b crash -t 200")));
  },
  async zone() {
    const zone = shell("getprop persist.sys.timezone");
    const now = clock();
    const at = Math.ceil(now / MINUTE) * MINUTE + 3 * 3_600_000;
    const ends = now + 40 * MINUTE;
    const wall = shell(`date -d @${at / 1000} +%H:%M`);
    state([alarm(1, at), timer(2, ends)]);
    try {
      shell("cmd alarm set-timezone Asia/Kolkata");
      const plan = await until("a new plan", () => { const next = state().plan; return next.find((row) => row.id === id(1))?.at !== at && next; });
      const moved = plan.find((row) => row.id === id(1)).at;
      check("the alarm keeps its time on the wall", shell(`date -d @${moved / 1000} +%H:%M`) === wall);
      check("the timer does not move", plan.find((row) => row.id === id(2)).at === ends);
    } finally {
      shell(`cmd alarm set-timezone ${zone}`);
    }
  },
  async clock() {
    // Someone sets the clock an hour ahead: a timer still takes as long as it did.
    const now = clock();
    state([timer(1, now + 40 * MINUTE)]);
    const automatic = shell("settings get global auto_time");
    shell("settings put global auto_time 0");
    try {
      check("the clock can be set", /^$|true/i.test(shell(`cmd alarm set-time ${now + 60 * MINUTE}`)));
      const row = await until("the timer to follow", () => state().rows.find((row) => row.data.endsAt !== now + 40 * MINUTE));
      check("40 minutes are still 40 minutes", Math.abs(row.data.endsAt - (now + 100 * MINUTE)) < 5000);
      check("nothing rang", !state().ringing.length);
    } finally {
      shell(`cmd alarm set-time ${Date.now()}; settings put global auto_time ${automatic}`);
    }
  },
  async update() {
    const at = nextMinute(10 * MINUTE);
    plan(at, [alarm(1, at)]);
    run(["install", "-r", "-t", APK]);
    const armed = await until("the alarm after the update", () => shell("dumpsys alarm").includes("com.famora.mobile.clock.DUE"));
    check("Android has the alarm after an update", armed && state().plan[0].at === at);
  },
  async refused() {
    shell(`appops set ${APP} USE_FULL_SCREEN_INTENT deny; pm revoke ${APP} android.permission.POST_NOTIFICATIONS`);
    try {
      const at = clock() + 30_000;
      plan(at, [timer(1, at)]);
      lock();
      await rings(at);
      console.log("  ok  rings without notifications and without the full screen");
      await unlock();
      shell(`am start -n ${APP}/.MainActivity`);
      await until("the ring screen when the app is opened", front, 30_000);
      await tap("Stop");
      await until("silence", () => !state().ringing.length);
      console.log("  ok  opening the app leads to the ring screen");
    } finally {
      shell(`appops set ${APP} USE_FULL_SCREEN_INTENT allow; pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
    }
  },
};
const wanted = process.argv.slice(2);
const size = statSync(APK).size;
if (!shell(`stat -c %s $(pm path ${APP} | head -1 | cut -d: -f2)`).startsWith(String(size)) || process.env.FAMORA_INSTALL) run(["install", "-r", "-t", APK]);
shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS; svc power stayon false; settings put global hide_error_dialogs 1; cmd connectivity airplane-mode enable; cmd media_session volume --stream 4 --set 5`);
shell(`locksettings clear --old ${PIN}; locksettings set-pin ${PIN}`);
let failed = 0;
try {
  for (const [name, scenario] of Object.entries(scenarios)) {
    if (wanted.length && !wanted.includes(name)) continue;
    console.log(name);
    try {
      // A restart that failed half way leaves a phone whose records are still closed.
      if (!state().unlocked) await unlock();
      clear();
      await scenario();
    } catch (error) {
      failed++;
      console.error(`  FAILED  ${error.message}`);
      shot(`failed-${name}`);
    }
    try { clear(); } catch { /* the next scenario says what is wrong */ }
  }
} finally {
  shell(`locksettings clear --old ${PIN}; cmd connectivity airplane-mode disable; dumpsys deviceidle unforce`);
}
process.exit(failed ? 1 : 0);
