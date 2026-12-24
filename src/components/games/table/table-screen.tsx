"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Eye, Flag, LogOut, Play, RotateCcw, UserPlus, WifiOff } from "lucide-react";

import { JoinQr } from "@/components/games/live/join-qr";
import { LiveAnnouncer, StagePanel } from "@/components/games/live/ui";
import { KeptOut } from "@/components/games/players/kept-out";
import { ManagePlayers } from "@/components/games/players/manage-players";
import { ChangeName, NameField } from "@/components/games/players/name";
import { BOARDS, GAME_OPTIONS, REASONS } from "@/components/games/table/boards";
import { InviteDialog } from "@/components/games/table/invite-dialog";
import { ReactionBar, SeatList } from "@/components/games/table/seats";
import { useTable, type TableControls } from "@/components/games/table/use-table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { formatJoinCode } from "@/lib/games/codes";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import { SEAT_LIMITS, type TableView } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import {
  answerInvitation,
  closeTable,
  joinTable,
  leaveTable,
  rematchTable,
  removeFromTable,
  resignTable,
  setReady,
  setTableName,
  startTable,
  updateTableSettings,
} from "@/server/actions/game-tables";

const BIG = "h-12 rounded-xl px-5";
type Question = "LEAVE" | "RESIGN" | "CLOSE";

/** One table, from its lobby to its result. */
export function TableScreen({ initial, siteUrl }: { initial: TableView; siteUrl: string }) {
  const t = useT();
  const router = useRouter();
  const table = useTable(initial);
  const { view, act, busy } = table;
  const [question, setQuestion] = useState<Question | null>(null);
  const game = t(GAME_NAMES[view.game]);
  const playing = view.role === "PLAYER";
  const home = () => router.push("/games");

  const confirm = async () => {
    const input = { tableId: view.tableId };
    if (question === "RESIGN") await act(() => resignTable(input));
    else if (await act(() => (question === "CLOSE" ? closeTable(input) : leaveTable(input)))) home();
  };

  if (table.keptOut) return <KeptOut message={table.keptOut} />;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4">
      <LiveAnnouncer message={announcement(view, t)} />
      {table.connection === "reconnecting" ? (
        <p role="status" className="flex items-center gap-2 rounded-2xl border border-[var(--play-amber)]/40 bg-[var(--play-amber-soft)] px-4 py-2.5 text-[13.5px]">
          <WifiOff className="size-4 shrink-0 text-[var(--play-amber)]" aria-hidden /> {t("Reconnecting… your game is saved.")}
        </p>
      ) : null}
      {table.lastError ? (
        <p role="status" className="rounded-2xl bg-muted px-4 py-2.5 text-[13.5px]">{t(table.lastError)}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold">{game}</h1>
        {view.role === "SPECTATOR" ? (
          <span className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-[13px]">
            <Eye className="size-4" aria-hidden /> {t("Watching")}
          </span>
        ) : null}
        {view.isHost && view.status !== "CANCELLED" ? <Players table={table} /> : null}
        {playing && view.status === "ACTIVE" ? (
          <Button variant="outline" className={BIG} disabled={busy} onClick={() => setQuestion("RESIGN")}>
            <Flag aria-hidden /> {t("Resign")}
          </Button>
        ) : null}
        {playing && (view.status === "ACTIVE" || view.status === "LOBBY") ? (
          <Button variant="ghost" className={BIG} disabled={busy} onClick={() => setQuestion("LEAVE")}>
            <LogOut aria-hidden /> {t("Leave")}
          </Button>
        ) : null}
        {view.canClose ? (
          <Button variant="ghost" className={BIG} disabled={busy} onClick={() => setQuestion("CLOSE")}>
            {t("Close table")}
          </Button>
        ) : null}
      </div>

      {view.status === "LOBBY" ? <Lobby table={table} siteUrl={siteUrl} /> : null}
      {view.status === "ACTIVE" || view.status === "FINISHED" ? <Running table={table} /> : null}
      {view.status === "CANCELLED" ? (
        <StagePanel className="px-6 py-12 text-center">
          <h2 className="text-2xl font-semibold">{t("This table was closed")}</h2>
          <Link href="/games" className="mt-5 inline-flex h-12 items-center rounded-xl bg-white/10 px-5 text-sm font-medium hover:bg-white/20">
            {t("Back to Playroom")}
          </Link>
        </StagePanel>
      ) : null}

      <AlertDialog open={question !== null} onOpenChange={(open) => !open && setQuestion(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {question === "RESIGN" ? t("Resign this game?") : question === "CLOSE" ? t("Close this table?") : t("Leave this table?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {question === "CLOSE"
                ? t("The game ends for everyone and has no winner.")
                : view.status === "ACTIVE"
                  ? t("This counts as a loss. To take a break, just close the page: your game stays saved.")
                  : t("Your seat becomes free for someone else.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-12">{t("Stay")}</AlertDialogCancel>
            <AlertDialogAction className="h-12" onClick={() => void confirm()}>
              {question === "RESIGN" ? t("Resign") : question === "CLOSE" ? t("Close table") : t("Leave")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The host sees who is who and may take people off the table. */
function Players({ table }: { table: TableControls }) {
  const t = useT();
  const { view, act, busy } = table;
  const real = new Map(view.identities?.map((player) => [player.seatId, player.memberName]));
  const others = view.seats.filter((seat) => !seat.isYou);
  const left = view.seats.filter((seat) => !seat.left).length;
  return (
    <ManagePlayers
      players={others
        .filter((seat) => !seat.left || view.status === "FINISHED")
        .map((seat) => ({ id: seat.id, name: seat.name, realName: real.get(seat.id) ?? seat.name }))}
      over={view.status === "FINISHED"}
      busy={busy}
      warning={view.status === "ACTIVE" && left <= 2 ? t("With one player left, the game ends without a winner.") : undefined}
      onRemove={async (seatId, block) => (await act(() => removeFromTable({ tableId: view.tableId, seatId, block }))) !== null}
    />
  );
}

function announcement(view: TableView, t: ReturnType<typeof useT>): string {
  if (view.status === "CANCELLED") return t("This table was closed");
  if (view.status === "FINISHED") return resultTitle(view, t);
  if (view.status === "LOBBY") return view.startBlock === null ? t("Everyone is ready.") : "";
  if (view.seat !== null && view.turnSeats.includes(view.seat)) return t("Your turn");
  const names = view.seats.filter((seat) => view.turnSeats.includes(seat.seat)).map((seat) => seat.name);
  return names.length ? t("{name} is playing", { name: names.join(", ") }) : "";
}

function resultTitle(view: TableView, t: ReturnType<typeof useT>): string {
  const winners = view.seats.filter((seat) => view.result?.winners.includes(seat.seat));
  if (!winners.length) return t("It's a draw");
  if (winners.some((seat) => seat.isYou)) return t("You won!");
  return t("{name} won", { name: winners.map((seat) => seat.name).join(", ") });
}

function Lobby({ table, siteUrl }: { table: TableControls; siteUrl: string }) {
  const t = useT();
  const router = useRouter();
  const { view, act, busy } = table;
  const [inviting, setInviting] = useState(false);
  const [name, setName] = useState("");
  const { tableId } = view;
  const me = view.seats.find((seat) => seat.isYou);
  const full = view.seats.length >= view.maxSeats;
  const limits = SEAT_LIMITS[view.game];
  const Options = GAME_OPTIONS[view.game];
  const link = `${siteUrl}/games/enter?code=${view.code}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t("Link copied"));
    } catch {
      toast.error(t("Couldn't copy the link."));
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <StagePanel className="p-6 sm:p-8">
        {view.code ? (
          <div className="flex flex-col items-center gap-5 text-center">
            <div>
              <p className="text-sm text-[var(--play-stage-muted)]">{t("Table code")}</p>
              <p className="mt-1 text-[40px] font-semibold leading-tight tracking-[0.1em] tabular-nums">{formatJoinCode(view.code)}</p>
              <p className="mt-1 text-sm text-[var(--play-stage-muted)]">{t("Family members enter it in the Playroom.")}</p>
            </div>
            <div className="hidden sm:block">
              <JoinQr url={link} size={148} />
            </div>
            <div className="flex w-full flex-wrap justify-center gap-2">
              {view.isHost ? (
                <button
                  type="button"
                  disabled={full}
                  onClick={() => setInviting(true)}
                  className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--play-coral)] px-5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:text-[#141c29]"
                >
                  <UserPlus className="size-4" aria-hidden /> {t("Invite family")}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void copy()}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-white/10 px-5 text-sm font-medium hover:bg-white/20"
              >
                <Copy className="size-4" aria-hidden /> {t("Copy link")}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <h2 className="text-2xl font-semibold">{view.invited ? t("You're invited") : t("Join this table?")}</h2>
            {full ? <p className="text-[var(--play-stage-muted)]">{t("This table is full.")}</p> : null}
            {view.role === "VISITOR" && !full ? (
              view.randomNames ? (
                <p className="text-[var(--play-stage-muted)]">{t("Everyone gets a random name at this table.")}</p>
              ) : (
                <NameField value={name} onChange={setName} onStage />
              )
            ) : null}
            <div className="flex flex-wrap justify-center gap-2">
              {view.role === "VISITOR" ? (
                <button
                  type="button"
                  disabled={busy || full}
                  onClick={() => void act(() => joinTable({ tableId, name }))}
                  className="inline-flex h-12 items-center rounded-xl bg-[var(--play-coral)] px-6 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:text-[#141c29]"
                >
                  {t("Take a seat")}
                </button>
              ) : null}
              {view.invited ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (await act(() => answerInvitation({ tableId, accept: false }))) router.push("/games");
                  }}
                  className="inline-flex h-12 items-center rounded-xl bg-white/10 px-5 text-sm font-medium hover:bg-white/20"
                >
                  {t("Decline")}
                </button>
              ) : null}
            </div>
          </div>
        )}
      </StagePanel>

      <div className="space-y-4">
        <SeatList
          table={table}
          onRemove={view.isHost ? (seat) => void act(() => removeFromTable({ tableId, seatId: seat.id })) : undefined}
        />
        {me && !view.randomNames ? (
          <ChangeName
            className="w-full"
            current={me.name}
            busy={busy}
            onSave={async (next) => (await act(() => setTableName({ tableId, name: next }))) !== null}
          />
        ) : null}
        {view.invitations.length ? (
          <ul className="space-y-1 px-1 text-sm text-muted-foreground" aria-label={t("Invited")}>
            {view.invitations.map((invitation, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span className="truncate">{invitation.name}</span>
                <span className="shrink-0">{invitation.status === "DECLINED" ? t("Declined") : t("No answer yet")}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {view.isHost ? (
          <div className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
            {limits.max > limits.min ? (
              <label className="flex min-h-14 items-center justify-between gap-4 text-[15px]">
                {t("Seats")}
                <select
                  value={view.maxSeats}
                  disabled={busy}
                  onChange={(event) => void act(() => updateTableSettings({ tableId, maxSeats: Number(event.target.value) }))}
                  className="h-12 rounded-xl border border-input bg-card px-3"
                >
                  {Array.from({ length: limits.max - limits.min + 1 }, (_, i) => limits.min + i).map((count) => (
                    <option key={count}>{count}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="flex min-h-14 items-center justify-between gap-4 text-[15px]">
              {t("Family can watch")}
              <Switch
                checked={view.allowSpectators}
                disabled={busy}
                onCheckedChange={(allowSpectators) => void act(() => updateTableSettings({ tableId, allowSpectators }))}
              />
            </label>
            <label className="flex min-h-14 items-center justify-between gap-4 text-[15px]">
              {t("Random names")}
              <Switch
                checked={view.randomNames}
                disabled={busy}
                onCheckedChange={(randomNames) => void act(() => updateTableSettings({ tableId, randomNames }))}
              />
            </label>
          </div>
        ) : null}
        {Options ? <Options table={table} /> : null}

        {view.isHost ? (
          <div className="space-y-2">
            <Button className="h-14 w-full rounded-xl text-base" disabled={busy || view.startBlock !== null} onClick={() => void act(() => startTable({ tableId }))}>
              <Play aria-hidden /> {t("Start the game")}
            </Button>
            {view.startBlock ? (
              <p className="text-center text-sm text-muted-foreground">
                {view.startBlock === "NEED_PLAYERS" ? t("Waiting for at least {count} players.", { count: limits.min }) : t("Waiting for everyone to be ready.")}
              </p>
            ) : null}
          </div>
        ) : me ? (
          <div className="space-y-2">
            <Button
              className="h-14 w-full rounded-xl text-base"
              variant={me.ready ? "outline" : "default"}
              disabled={busy}
              onClick={() => void act(() => setReady({ tableId, ready: !me.ready }))}
            >
              {me.ready ? t("I'm not ready") : t("I'm ready")}
            </Button>
            {me.ready ? <p className="text-center text-sm text-muted-foreground">{t("Waiting for the host to start.")}</p> : null}
          </div>
        ) : null}
        {me ? <ReactionBar table={table} /> : null}
      </div>
      {inviting ? <InviteDialog table={table} open onOpenChange={setInviting} /> : null}
    </div>
  );
}

function Running({ table }: { table: TableControls }) {
  const t = useT();
  const router = useRouter();
  const { view, act, busy } = table;
  const Board = BOARDS[view.game];
  const reason = view.result && REASONS[view.game]?.[view.result.reason];
  const wasPlaying = view.seats.some((seat) => seat.isYou);
  const rematch = async () => {
    const next = await act(() => rematchTable({ tableId: view.tableId }));
    if (next) router.push(`/games/table/${next.tableId}`);
  };
  return (
    <>
      {view.status === "FINISHED" ? (
        <StagePanel className="px-6 py-8 text-center">
          <h2 className="text-[28px] font-semibold">{resultTitle(view, t)}</h2>
          {reason ? <p className="mt-1 text-[var(--play-stage-muted)]">{t(reason)}</p> : null}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {wasPlaying && (view.rematchId || view.canHost) ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void rematch()}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--play-coral)] px-5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:text-[#141c29]"
              >
                <RotateCcw className="size-4" aria-hidden /> {view.rematchId ? t("Join the rematch") : t("Rematch")}
              </button>
            ) : null}
            <Link href="/games" className="inline-flex h-12 items-center rounded-xl bg-white/10 px-5 text-sm font-medium hover:bg-white/20">
              {t("Back to Playroom")}
            </Link>
          </div>
        </StagePanel>
      ) : null}
      {Board ? <Board table={table} /> : <SeatList table={table} />}
      {view.role === "PLAYER" ? <ReactionBar table={table} /> : null}
    </>
  );
}
