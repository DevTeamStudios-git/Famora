"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma/client";
import { getAccessState } from "@/lib/auth/session";
import {
  LOCALE_COOKIE,
  isLocale,
  type Locale,
} from "@/lib/i18n/config";

const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Change the app language for this browser and, when signed in, persist it on
 * the account so it follows the member across devices.
 */
export async function setLocale(locale: string): Promise<{ ok: boolean }> {
  if (!isLocale(locale)) return { ok: false };
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: ONE_YEAR,
    sameSite: "lax",
  });

  const access = await getAccessState();
  if (access.status === "authorized") {
    const current = await prisma.userSettings.findUnique({
      where: { userId: access.user.id },
      select: { appearanceJson: true },
    });
    const json =
      current?.appearanceJson &&
      typeof current.appearanceJson === "object" &&
      !Array.isArray(current.appearanceJson)
        ? (current.appearanceJson as Record<string, unknown>)
        : {};
    const language =
      json.language &&
      typeof json.language === "object" &&
      !Array.isArray(json.language)
        ? (json.language as Record<string, unknown>)
        : {};
    await prisma.$transaction([
      prisma.user.update({
        where: { id: access.user.id },
        data: { language: locale satisfies Locale },
      }),
      prisma.userSettings.upsert({
        where: { userId: access.user.id },
        create: {
          userId: access.user.id,
          appearanceJson: { ...json, language: { ...language, locale } },
        },
        update: {
          appearanceJson: { ...json, language: { ...language, locale } },
        },
      }),
    ]);
  }

  revalidatePath("/", "layout");
  return { ok: true };
}
