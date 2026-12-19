"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, LogOut, MoreHorizontal, PenLine, Plus, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initialsOf } from "@/lib/initials";
import { cn } from "@/lib/utils";
import {
  addConversationMembers,
  leaveConversation,
  renameConversation,
  startConversation,
} from "@/server/actions/dms";

export type DmPerson = { id: string; name: string; avatarUrl: string | null };

export type DmConversation = {
  id: string;
  isGroup: boolean;
  name: string;
  avatars: { name: string; avatarUrl: string | null }[];
  memberIds: string[];
  participantNames: string[];
  preview: string;
  lastAt: string;
  unread: boolean;
};

function PersonAvatar({ name, avatarUrl, className }: { name: string; avatarUrl: string | null; className?: string }) {
  return (
    <Avatar className={cn("size-9 border-2 border-card", className)}>
      {avatarUrl ? <AvatarImage src={avatarUrl} alt="" /> : null}
      <AvatarFallback className="text-[12px]">{initialsOf(name)}</AvatarFallback>
    </Avatar>
  );
}

/** One avatar for a person, a small stack for a group. */
function ConversationAvatar({ conversation }: { conversation: DmConversation }) {
  const [first, second] = conversation.avatars;
  if (!first)
    return (
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Users className="size-4" aria-hidden />
      </span>
    );
  if (!conversation.isGroup || !second) return <PersonAvatar {...first} className="size-10" />;
  return (
    <span className="relative block size-10 shrink-0" aria-hidden>
      <PersonAvatar {...first} className="absolute left-0 top-0 size-7" />
      <PersonAvatar {...second} className="absolute bottom-0 right-0 size-7" />
    </span>
  );
}

function shortTime(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function DmConversationList({
  conversations,
  activeId,
}: {
  conversations: DmConversation[];
  activeId: string | null;
}) {
  if (!conversations.length)
    return (
      <p className="rounded-2xl border border-dashed border-border p-5 text-sm text-muted-foreground">
        Your conversations will show up here.
      </p>
    );
  return (
    <nav className="flex max-h-[calc(100dvh-var(--topbar-height)-11rem)] flex-col gap-1 overflow-y-auto rounded-2xl border border-border bg-card p-2">
      {conversations.map((c) => (
        <Link
          key={c.id}
          href={`/dms?conversation=${c.id}`}
          aria-current={c.id === activeId ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-accent",
            c.id === activeId && "bg-accent",
          )}
        >
          <ConversationAvatar conversation={c} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className={cn("truncate text-[14px]", c.unread ? "font-semibold" : "font-medium")}>{c.name}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">{shortTime(c.lastAt)}</span>
            </span>
            <span className="flex items-center gap-2">
              <span className={cn("truncate text-[13px]", c.unread ? "text-foreground" : "text-muted-foreground")}>
                {c.preview}
              </span>
              {c.unread ? <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
            </span>
          </span>
        </Link>
      ))}
    </nav>
  );
}

/** Checkbox list of family members, used to start a conversation or add people to a group. */
function PeoplePicker({
  people,
  selected,
  onToggle,
}: {
  people: DmPerson[];
  selected: Set<string>;
  onToggle: (id: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const shown = people.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="space-y-2">
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search family members" aria-label="Search family members" />
      <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label="Family members">
        {shown.map((p) => {
          const on = selected.has(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onToggle(p.id)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-accent",
                  on && "bg-accent",
                )}
              >
                <PersonAvatar name={p.name} avatarUrl={p.avatarUrl} className="size-8" />
                <span className="flex-1 truncate text-[14px]">{p.name}</span>
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-md border",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-border",
                  )}
                  aria-hidden
                >
                  {on ? <Check className="size-3.5" /> : null}
                </span>
              </button>
            </li>
          );
        })}
        {!shown.length ? <li className="px-2 py-3 text-sm text-muted-foreground">No one matches.</li> : null}
      </ul>
    </div>
  );
}

function useSelection() {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return { selected, toggle, reset: () => setSelected(new Set()) };
}

export function NewConversationButton({ people }: { people: DmPerson[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [pending, start] = React.useTransition();
  const { selected, toggle, reset } = useSelection();
  const isGroup = selected.size > 1;

  const submit = () =>
    start(async () => {
      const result = await startConversation({ memberIds: [...selected], title: isGroup ? title : undefined });
      if (!result.ok) return void toast.error(result.error);
      setOpen(false);
      reset();
      setTitle("");
      router.push(`/dms?conversation=${result.data.id}`);
      router.refresh();
    });

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!people.length}>
        <Plus className="size-4" aria-hidden /> New message
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New message</DialogTitle>
            <DialogDescription>Pick one person for a private chat, or several to start a group.</DialogDescription>
          </DialogHeader>
          <PeoplePicker people={people} selected={selected} onToggle={toggle} />
          {isGroup ? (
            <div className="space-y-1.5">
              <label htmlFor="dm-group-name" className="text-sm font-medium">
                Group name <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Input id="dm-group-name" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Weekend plans" />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!selected.size || pending}>
              {pending ? "Starting…" : isGroup ? `Start group (${selected.size + 1})` : "Start chat"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DmHeader({ conversation, people }: { conversation: DmConversation; people: DmPerson[] }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<"rename" | "add" | "leave" | null>(null);
  const [title, setTitle] = React.useState(conversation.name);
  const [pending, start] = React.useTransition();
  const { selected, toggle, reset } = useSelection();
  const addable = people.filter((p) => !conversation.memberIds.includes(p.id));

  const close = () => {
    setDialog(null);
    reset();
  };
  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, after?: () => void) =>
    start(async () => {
      const result = await action();
      if (!result.ok) return void toast.error(result.error);
      close();
      after?.();
      router.refresh();
    });

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5">
      <Link href="/dms" className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent md:hidden" aria-label="Back to conversations">
        <ArrowLeft className="size-4" />
      </Link>
      <ConversationAvatar conversation={conversation} />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[15px] font-semibold">{conversation.name}</h2>
        <p className="truncate text-[12px] text-muted-foreground">
          {conversation.isGroup
            ? `You and ${conversation.participantNames.join(", ")}`
            : "Private conversation"}
        </p>
      </div>
      {conversation.isGroup ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Group options">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setDialog("rename")}>
              <PenLine className="size-4" aria-hidden /> Rename group
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog("add")} disabled={!addable.length}>
              <UserPlus className="size-4" aria-hidden /> Add people
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setDialog("leave")} className="text-destructive focus:text-destructive">
              <LogOut className="size-4" aria-hidden /> Leave group
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent className="sm:max-w-md">
          {dialog === "rename" ? (
            <>
              <DialogHeader>
                <DialogTitle>Rename group</DialogTitle>
                <DialogDescription>Everyone in the group sees the new name.</DialogDescription>
              </DialogHeader>
              <Input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} aria-label="Group name" />
              <DialogFooter>
                <Button variant="outline" onClick={close}>Cancel</Button>
                <Button disabled={pending || !title.trim()} onClick={() => run(() => renameConversation(conversation.id, title))}>
                  Save name
                </Button>
              </DialogFooter>
            </>
          ) : dialog === "add" ? (
            <>
              <DialogHeader>
                <DialogTitle>Add people</DialogTitle>
                <DialogDescription>New members can read the whole conversation.</DialogDescription>
              </DialogHeader>
              <PeoplePicker people={addable} selected={selected} onToggle={toggle} />
              <DialogFooter>
                <Button variant="outline" onClick={close}>Cancel</Button>
                <Button disabled={pending || !selected.size} onClick={() => run(() => addConversationMembers(conversation.id, [...selected]))}>
                  Add {selected.size || ""}
                </Button>
              </DialogFooter>
            </>
          ) : dialog === "leave" ? (
            <>
              <DialogHeader>
                <DialogTitle>Leave “{conversation.name}”?</DialogTitle>
                <DialogDescription>You won&rsquo;t see new messages unless someone adds you back.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={close}>Stay</Button>
                <Button
                  variant="destructive"
                  disabled={pending}
                  onClick={() => run(() => leaveConversation(conversation.id), () => router.push("/dms"))}
                >
                  Leave group
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
