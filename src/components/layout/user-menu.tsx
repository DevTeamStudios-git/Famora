"use client";

import * as React from "react";
import { LogOut, Settings, ShieldCheck, SmilePlus, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Avatar, AvatarFallback, AvatarImage, initialsOf } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MyStatusLine, StatusDialog } from "@/components/status/status-dialog";
import { WithStatus } from "@/components/status/status-dot";
import { leaveStatus, useStatuses } from "@/components/status/status-provider";
import { useT } from "@/lib/i18n/client";

export type ShellUser = {
  name: string;
  email: string;
  avatarUrl?: string | null;
  /** Public display role label (never internal role). */
  displayRoleLabel: string;
};

type UserMenuProps = {
  user: ShellUser;
};

export function UserMenu({ user }: UserMenuProps) {
  const t = useT();
  const router = useRouter();
  const { statuses } = useStatuses();
  const [choosing, setChoosing] = React.useState(false);

  async function handleSignOut() {
    await leaveStatus();
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="overflow-visible rounded-full p-0" aria-label={t("Account menu")}>
            <WithStatus state={statuses?.me.state ?? null}>
              <Avatar className="h-8 w-8">
                {user.avatarUrl ? (
                  <AvatarImage src={user.avatarUrl} alt={user.name} />
                ) : null}
                <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
              </Avatar>
            </WithStatus>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-foreground">{user.name}</span>
              <span className="text-xs text-muted-foreground">{user.email}</span>
              <span className="mt-1 text-xs text-muted-foreground">
                {t(user.displayRoleLabel)}
              </span>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {statuses ? (
            <DropdownMenuItem onSelect={() => setChoosing(true)}>
              <SmilePlus aria-hidden />
              <span className="grid min-w-0 gap-0.5">
                {t("Set your status")}
                <span className="text-xs text-muted-foreground">
                  <MyStatusLine />
                </span>
              </span>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => router.push("/settings/profile")}>
            <User /> {" "}{t("My Profile")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => router.push("/settings/role")}>
            <ShieldCheck /> {" "}{t("My Role & Permissions")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => router.push("/settings")}>
            <Settings /> {" "}{t("Settings")}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={handleSignOut}>
            <LogOut /> {" "}{t("Sign out")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <StatusDialog open={choosing} onOpenChange={setChoosing} />
    </>
  );
}