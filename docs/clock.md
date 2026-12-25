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
| `stopwatch` | `Stopwatch` in `timers.ts` | |

Snoozing and "last look" belong to one device (`RingState`; `store.setLocal` on the web,
`ClockStore` on the phone) and are not synced.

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

- After a restart Android keeps the member's files closed until the first unlock. Alarms
  and running timers are therefore copied to storage that can be read before that, and
  nothing else is.
- Alarms nobody answers stop after 10 minutes and are shown as missed.

| Permission | When it is refused |
|---|---|
| Exact alarms: automatic from Android 13, a switch on 12 | Rings late, with Android's own sound |
| Notifications: asked for from Android 13 | Sound, but no screen by itself; opening Famora shows it |
| Full screen: on by default, a switch from Android 14 | Sound and a notification |

`clockProblems` in `mobile/src/clock/native.ts` says this to the member. Force-stopping the
app in Android's settings cancels its alarms until it is opened again; no app can change that.

## Tests

- `pnpm exec vitest run src/lib/tools/clock src/components/tools/clock src/server/tools`
- `npx jest __tests__/personal.test.ts` in `mobile`
- `gradlew :app:testDebugUnitTest` in `mobile/android`
- `node scripts/android-clock-test.mjs`: really rings on an emulator
