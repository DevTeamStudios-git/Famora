"use server";
import { requireAccess } from "@/server/workspace-access";
import { chooseStatus } from "@/server/status";
import type { StatusChoice } from "@/lib/status/status";

export async function setMyStatus(choice: StatusChoice) {
  return chooseStatus(await requireAccess(), choice);
}
