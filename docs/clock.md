# Clock

Built on `docs/personal-tools.md`. Its rules are in `src/lib/tools/clock`, copied to
`mobile/src/clock/common` by `scripts/shared-mobile.mjs`.

## Time

Everything is worked out from moments (milliseconds since 1970) and the time now.
Nothing counts ticks, so a sleeping tab, a reload or a closed app changes nothing.

- **Alarms** keep a wall time and follow the zone the device is in. A time that spring
  skips rings an hour later; one that autumn repeats rings the first time.
- **"Once" alarms** keep the day they are for, and are off after it by themselves. No
  device has to write that down.
- **Timers** keep the moment they end. Snoozing changes that moment, not their length.
- `takeDue` finds everything that became due since the last look, so a slow tab misses
  nothing. More than 10 minutes late counts as missed and makes no noise.

`ClockTime.kt` has the same rules, because a phone must plan the next ring without the
app. Both sides are tested with `schedule-cases.json`: add a case there for a new rule.

## Records

| kind | data | |
|---|---|---|
| `alarm` | `Alarm` in `alarms.ts` | rings on every signed-in phone, and in an open tab |
| `timer` | `Timer` in `timers.ts` | seen everywhere, rings only on `device`, where it was started |
| `stopwatch` | `Stopwatch` in `timers.ts` | one, with a fixed id |
| `city` | `City` in `cities.ts` | the id follows from the name, so adding twice is one |

Snoozing and "last look" belong to one device (`RingState`; `store.setLocal` on the web,
`ClockStore` on the phone) and are not synced.

Settings are in `src/lib/tools/clock-settings.ts` and belong to the profile all tools share.

## Ringing in a browser

A page that is closed cannot ring, and the Clock says so. While any personal tool is open,
`ClockKeeper` (`src/components/tools/clock/keeper.tsx`) rings on top of it.

- A small worker (`wake.worker.ts`) keeps the time, because browsers slow down the timers of
  a hidden tab. It is only a wake-up: what is due is always worked out from the time.
- What rings, is snoozed or was missed is `Desk` (`desk.ts`), saved in this browser. A reload
  goes on ringing.
- With several tabs open all show the ring screen and one makes the noise (`navigator.locks`).
- Notifications go through the service worker (`sw.js` opens the Clock on a tap).
- The screen can be kept on while a timer runs; that only works while the tab is visible.

## Sounds

- **Built in.** `sounds.ts` describes twelve sounds as notes; nothing is loaded. `ClockTones.kt`
  has the same list for the phone. `sound-cases.json` holds samples of both: after a change
  delete it, run `sounds.test.ts`, then the Kotlin test.
- **Uploaded.** At most 10 of 30 seconds (`own-sounds.ts`). The file itself is never kept: the
  browser or phone that takes it in decodes it, makes it mono and as loud as an alarm, and saves
  it in our own small format (IMA ADPCM, 11 KB a second; `codec.ts`, `ClockTones.kt`). It is
  saved as records, `sound` with its name and up to eight `sound-part`, so it syncs, works
  offline and is in the backup like everything else. An alarm names it as `own:<id>`.
- **Missing.** An alarm whose sound was deleted or has not arrived yet rings with "Digital". So
  do versions that do not know a sound. A push message brings a new alarm, not a new sound: that
  comes when the app is next open.
- **Volume** is the setting `clock.volume`. A browser can only be as loud as the computer is set.
  The phone's alarm volume is set to it while something rings and put back afterwards
  (`ClockVolume.kt`). If Android ended the app in the middle, that happens after the next alarm
  or when Famora is opened: from Android 17 on an app in the background cannot do it. Pressing the volume keys
  while it rings wins. A change made on another device reaches the phone when the app is next open.

## The old Clock app

It kept its data in its own page (`clk_cfg`, `clk_alarms`, `clk_world`). Clock → More has a
script to run there; it saves `old-clock.json`, which the same page reads. `import.ts` checks
every value, skips the three untouched examples, and gives each entry an id that follows from
the old one. Importing again therefore adds nothing twice and changes nothing edited since.
A phone gets the result by syncing.

## Between web and phone

- **Web to phone.** After a sync the server sends changed alarms to the member's phones
  in the push message itself (`src/server/tools/tell-phones.ts`). The phone sets them with
  the app closed. This needs notifications to be turned on for that phone in Famora. If
  they are off, or the message is lost, the alarm arrives when the app is next opened.
- **Phone to web.** The phone saves first (`ToolDatabase.kt`), then sends to
  `POST /api/mobile/tools-sync`: at once, or when the app is next open with a connection.
  Stopping a timer on the lock screen is such a change too.
- Both follow `records.ts`. `mobile/src/personal` is for every tool, not only the clock.
- Signing out stops all alarms on that phone.

## Ringing on Android

`ClockAlarms.tick` runs after every change, push message, restart, update, and time or
zone change. It rings what is due and asks Android for the next one (`setAlarmClock`).
`ClockRingService` makes the noise; `ClockRingActivity` is the screen over the lock screen.

- After a restart Android keeps the member's files closed until the first unlock. Alarms,
  running timers and uploaded sounds are therefore copied to storage that can be read before
  that, and nothing else is.
- Alarms nobody answers stop after 10 minutes and are shown as missed.

| Permission | When it is refused |
|---|---|
| Exact alarms: automatic from Android 13, a switch on 12 | Rings late, with Android's own sound |
| Notifications: asked for from Android 13 | Sound, but no screen by itself; opening Famora shows it |
| Full screen: on by default, a switch from Android 14 | Sound and a notification |

`clockProblems` in `mobile/src/clock/native.ts` says this to the member. Force-stopping the
app in Android's settings cancels its alarms until it is opened again; no app can change that.

## Without a connection on Android

The app cannot sign in without a connection, but the phone knows whose alarms it keeps. The
start screen then offers "Open Clock" (`member()` in `ToolsNativeModule.kt`). Signing out
forgets this.

## Tests

- `pnpm exec vitest run src/lib/tools/clock src/components/tools/clock src/server/tools`
- `e2e-auth/clock.spec.ts`: the whole Clock in a browser. Notifications need real Chrome, and
  the offline test a production build
- `npx jest __tests__/personal.test.ts __tests__/clock.test.tsx` in `mobile`
- `gradlew :app:testDebugUnitTest` in `mobile/android`
- `node scripts/android-clock-test.mjs`: really rings on an emulator
