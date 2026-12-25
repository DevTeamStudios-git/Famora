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
  "clock.sound": {
    type: "choice", section: "New alarms", label: "Sound", default: "digital",
    options: [["digital", "Digital"], ["classic", "Classic"], ["gentle", "Gentle"], ["loud", "Loud"]],
  },
  "clock.vibrate": { type: "toggle", section: "New alarms", label: "Vibrate", default: true, words: "vibration haptic" },
  "clock.challenge": { type: "toggle", section: "New alarms", label: "Solve a sum to stop", default: false, words: "math maths challenge" },
  "clock.awake": {
    type: "choice", section: "In the browser", label: "Keep the screen on", default: "timers", words: "wake lock awake sleep",
    options: [["off", "Never"], ["timers", "While a timer runs"], ["always", "While an alarm or timer waits"]],
    hint: "A sleeping computer cannot ring. This uses more battery.",
  },
} as const satisfies SettingDefs;
