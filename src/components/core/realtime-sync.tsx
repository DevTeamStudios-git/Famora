"use client";

// Live family updates. Database triggers broadcast a tiny `change` signal
// ({ table, op } — never row data) on the private topic
// `family:{familyId}:activity` (see supabase/migrations/*family_change_broadcasts).
// This component listens once per tab, re-renders the current route's server
// data, and re-emits the signal as a window event for client components that
// keep their own state (e.g. the agenda's fetched date range).

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { LOCAL_PATHS } from "@/lib/tools/paths";
import { REALTIME_CHANNELS, STATUS_EVENT } from "@/lib/realtime/channels";

export const FAMILY_CHANGE_EVENT = "famora:change";
/** Someone's status changed. The page itself needs no refresh for it. */
export const STATUS_CHANGE_EVENT = "famora:status";
export type FamilyChange = { table: string; op: string };

/** Routes whose components already apply live updates themselves. */
const SELF_SYNCING = ["/chat", ...LOCAL_PATHS];

function userIsBusy() {
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true;
  const focused = document.activeElement;
  return (
    focused instanceof HTMLInputElement ||
    focused instanceof HTMLTextAreaElement ||
    focused instanceof HTMLSelectElement ||
    (focused instanceof HTMLElement && focused.isContentEditable)
  );
}

export function RealtimeSync({ familyId }: { familyId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let disposed = false;
    let pending = false;
    let timer: number | undefined;
    const supabase = getSupabaseBrowserClient();

    const flush = () => {
      timer = undefined;
      if (!pending || disposed) return;
      // Offline, a failed refresh would swap the app for the browser's error page.
      if (!navigator.onLine) return; // retried on online
      if (document.visibilityState !== "visible" || userIsBusy()) return; // retried on focusout / visibility
      pending = false;
      if (!SELF_SYNCING.some((p) => pathRef.current.startsWith(p))) router.refresh();
    };
    const schedule = () => {
      if (timer === undefined) timer = window.setTimeout(flush, 250);
    };
    const resume = () => {
      if (pending) schedule();
    };

    const channel = supabase.channel(REALTIME_CHANNELS.familyActivity(familyId), {
      config: { private: true },
    });
    channel.on("broadcast", { event: "change" }, ({ payload }) => {
      window.dispatchEvent(
        new CustomEvent<FamilyChange>(FAMILY_CHANGE_EVENT, { detail: payload as FamilyChange }),
      );
      pending = true;
      schedule();
    });

    channel.on("broadcast", { event: STATUS_EVENT }, () => {
      window.dispatchEvent(new Event(STATUS_CHANGE_EVENT));
    });

    void (async () => {
      // Private channels authorize with the signed-in user's JWT.
      const { data } = await supabase.auth.getSession();
      if (disposed) return;
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (disposed) return;
      channel.subscribe((status) => {
        // After a reconnect, catch up on anything missed while offline.
        if (status === "SUBSCRIBED") resume();
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") pending = true;
      });
    })();

    document.addEventListener("focusout", resume);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("focusout", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      void supabase.removeChannel(channel);
    };
  }, [familyId, router]);

  return null;
}

/** Runs `onChange` whenever one of `tables` changes anywhere in the family. */
export function useFamilyChange(tables: readonly string[], onChange: () => void) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });
  const key = tables.join(",");
  useEffect(() => {
    const watched = new Set(key.split(","));
    let timer: number | undefined;
    const handler = (event: Event) => {
      const { table } = (event as CustomEvent<FamilyChange>).detail ?? {};
      if (!table || !watched.has(table)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => callback.current(), 200);
    };
    window.addEventListener(FAMILY_CHANGE_EVENT, handler);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(FAMILY_CHANGE_EVENT, handler);
    };
  }, [key]);
}
