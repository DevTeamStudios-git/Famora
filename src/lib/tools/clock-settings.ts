import type { SettingDefs } from "./settings";

/** The Clock's own settings. The time format and the theme belong to all tools. */
export const CLOCK_SETTINGS = {
  "clock.face": {
    type: "choice", section: "Clock face", label: "Clock shows", default: "both", words: "digital analog hands",
    options: [["both", "Both"], ["digital", "Digital"], ["analog", "Analog"]],
  },
  "clock.snooze": {
    type: "choice", section: "New alarms", label: "Snooze", default: "10", words: "minutes default",
    options: [["0", "Off"], ["5", "5 min"], ["10", "10 min"], ["15", "15 min"], ["20", "20 min"]],
    hint: "Each alarm can have its own.",
  },
  "clock.vibrate": { type: "toggle", section: "New alarms", label: "Vibrate", default: true, words: "vibration haptic" },
  "clock.challenge": { type: "toggle", section: "New alarms", label: "Solve a sum to stop", default: false, words: "math maths challenge" },
  "clock.volume": {
    type: "range", section: "Alarm sound", label: "Alarm volume", min: 10, max: 100, step: 10, unit: "%", default: 80, words: "loud quiet louder",
    hint: "On an Android phone, alarms use this instead of the phone's own alarm volume.",
  },
  "clock.sound": {
    type: "choice", section: "Alarm sound", label: "Sound for new alarms", default: "digital", words: "ringtone music upload own",
    // The same as SOUND_NAMES in clock/sounds.ts, which a test compares.
    options: [
      ["digital", "Digital"], ["classic", "Classic"], ["gentle", "Gentle"], ["loud", "Loud"], ["siren", "Siren"], ["bell", "Bell"],
      ["chime", "Chime"], ["marimba", "Marimba"], ["birds", "Birds"], ["pulse", "Pulse"], ["sunrise", "Sunrise"], ["telephone", "Telephone"],
    ],
    other: (value): value is `own:${string}` => typeof value === "string" && /^own:[0-9a-f-]{36}$/.test(value),
  },
  "clock.awake": {
    type: "choice", section: "In the browser", label: "Keep the screen on", default: "timers", words: "wake lock awake sleep",
    options: [["off", "Never"], ["timers", "While a timer runs"], ["always", "While an alarm or timer waits"]],
    hint: "A sleeping computer cannot ring. This uses more battery.",
  },
} as const satisfies SettingDefs;
