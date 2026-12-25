/** A focus timer that goes by the clock, so a sleeping tab does not slow it. */
export const FOCUS_MINUTES = 25;
export const BREAK_MINUTES = 5;
export type Pomodoro = { phase: "focus" | "break"; endsAt: number | null; left: number };
const lengthOf = (phase: Pomodoro["phase"]) => (phase === "focus" ? FOCUS_MINUTES : BREAK_MINUTES) * 60_000;

export const freshPomodoro = (phase: Pomodoro["phase"] = "focus"): Pomodoro => ({ phase, endsAt: null, left: lengthOf(phase) });
export const leftOf = (timer: Pomodoro, now: number) => (timer.endsAt === null ? timer.left : Math.max(0, timer.endsAt - now));
export const startPomodoro = (timer: Pomodoro, now: number): Pomodoro => (timer.endsAt === null ? { ...timer, endsAt: now + timer.left } : timer);
export const pausePomodoro = (timer: Pomodoro, now: number): Pomodoro => ({ ...timer, left: leftOf(timer, now), endsAt: null });
/** The next phase waits for the member to start it. */
export const finishPomodoro = (timer: Pomodoro): Pomodoro => freshPomodoro(timer.phase === "focus" ? "break" : "focus");
export const clockText = (left: number) => { const seconds = Math.ceil(left / 1000); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; };
