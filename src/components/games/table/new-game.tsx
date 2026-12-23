"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { TableGame } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import { createTable } from "@/server/actions/game-tables";

/** On a game's own page: its options, then the button that opens the table. */
export function NewGameButton({ game, settings, children }: { game: TableGame; settings: Record<string, unknown>; children: (busy: boolean) => ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const result = await createTable({ game, settings });
      if (result.ok) return router.push(`/games/table/${result.data.tableId}`);
      toast.error(t(result.error));
    } catch {
      toast.error(t("Couldn't reach Famora. Check your connection and try again."));
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      {children(busy)}
      <Button className="h-14 w-full rounded-xl text-base" disabled={busy} onClick={() => void create()}>
        {t("Create the game")}
      </Button>
    </div>
  );
}
