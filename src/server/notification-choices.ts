import "server-only";
import { z } from "zod";
import { CHAT_LEVELS, DEFAULT_QUIET, LOCK_SCREENS, type QuietHours } from "@/lib/notifications/settings";

// Reads the choices kept as JSON. What is missing or damaged counts as not
// chosen, so a bad value can never stop a notification from being written.

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid time.");
export const quietSchema = z
  .object({
    enabled: z.boolean(),
    start: time,
    end: time,
    days: z.array(z.number().int().min(0).max(6)).max(7).transform((days) => [...new Set(days)].sort()),
    timeZone: z
      .string()
      .max(64)
      .refine((zone) => {
        try {
          return Boolean(new Intl.DateTimeFormat("en", { timeZone: zone }));
        } catch {
          return false;
        }
      }, "Enter a valid time zone, such as America/Toronto."),
    allowDirect: z.boolean(),
  })
  .refine((quiet) => quiet.start !== quiet.end, "Choose different start and end times.")
  .refine((quiet) => !quiet.enabled || quiet.days.length > 0, "Choose at least one day.");

export function quietOf(json: unknown): QuietHours {
  const saved = quietSchema.safeParse(json);
  return saved.success ? saved.data : DEFAULT_QUIET;
}

const choicesSchema = z.object({
  chat: z.enum(CHAT_LEVELS).catch("mentions"),
  /** The switch for all phones together. */
  push: z.boolean().catch(true),
  pushChat: z.enum(CHAT_LEVELS).catch("mentions"),
  lockScreen: z.enum(LOCK_SCREENS).catch("sender"),
});
export const choicesOf = (json: unknown) =>
  choicesSchema.parse(json && typeof json === "object" && !Array.isArray(json) ? json : {});
