"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CHAT_LEVEL_LABELS,
  CHAT_LEVELS,
  type ChatLevel,
  LOCK_SCREEN_LABELS,
  LOCK_SCREENS,
  type LockScreen,
  type NotificationSettings,
  type QuietHours,
} from "@/lib/notifications/settings";
import { useLocale, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { forgetMyDevice, saveNotificationSettings, setConversationMute, type SettingsChange } from "@/server/actions/notifications";

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div>
        <h2 id={id} className="text-[17px] font-medium">
          {title}
        </h2>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="divide-y divide-border rounded-2xl border bg-card">{children}</div>
    </section>
  );
}
function Row({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) {
  const id = React.useId();
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
      <label htmlFor={id} className="min-w-0 text-sm">
        {label}
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </label>
      {children(id)}
    </div>
  );
}

function Choice<T extends string>({
  id,
  value,
  options,
  labels,
  onChange,
}: {
  id: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}) {
  const t = useT();
  return (
    <select
      id={id}
      className="h-10 max-w-[60%] rounded-md border bg-background px-3 text-sm"
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {t(labels[option])}
        </option>
      ))}
    </select>
  );
}

export function NotificationSettingsForm({ initial }: { initial: NotificationSettings }) {
  const t = useT();
  const locale = useLocale();
  const [settings, setSettings] = React.useState(initial);
  // Saves one after the other; what is on screen is always the last choice.
  const queue = React.useRef(Promise.resolve());
  const waiting = React.useRef(0);
  const saved = React.useRef(initial);

  const run = (next: NotificationSettings, send: () => Promise<{ ok: true; data?: unknown } | { ok: false; error: string }>) => {
    setSettings(next);
    waiting.current++;
    queue.current = queue.current.then(async () => {
      const result = await send().catch(() => ({ ok: false as const, error: "Could not save. Please try again." }));
      waiting.current--;
      if (result.ok) {
        saved.current = next;
      } else {
        toast.error(t(result.error));
        if (!waiting.current) setSettings(saved.current);
      }
    });
  };
  const change = (part: Partial<NotificationSettings>, sent: SettingsChange) =>
    run({ ...settings, ...part }, () => saveNotificationSettings(sent));
  const { push } = settings;
  const changePush = (part: Partial<NotificationSettings["push"]>, sent: SettingsChange) =>
    change({ push: { ...push, ...part } }, sent);
  const quiet = (part: Partial<QuietHours>) => {
    // The clock that counts is the one of the member, so take it from here.
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const next = { ...settings.quiet, ...part, timeZone };
    change({ quiet: next }, { quiet: next });
  };
  const until = (iso: string | null) =>
    iso
      ? t("Until {time}", { time: new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) })
      : t("Until I turn it back on");
  // 1 January 2023 was a Sunday.
  const day = (index: number, weekday: "short" | "long") =>
    new Intl.DateTimeFormat(locale, { weekday, timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + index)));

  return (
    <div className="space-y-8">
      <Section title={t("What to notify me about")}>
        <Row label={t("Family chat")}>
          {(id) => (
            <Choice<ChatLevel>
              id={id}
              value={settings.chat}
              options={CHAT_LEVELS}
              labels={CHAT_LEVEL_LABELS}
              onChange={(chat) => change({ chat }, { chat })}
            />
          )}
        </Row>
        {CATEGORIES.map((category) => (
          <Row key={category} label={t(CATEGORY_LABELS[category])}>
            {(id) => (
              <Switch
                id={id}
                checked={settings.categories[category]}
                onCheckedChange={(enabled) =>
                  change({ categories: { ...settings.categories, [category]: enabled } }, { category, enabled })
                }
              />
            )}
          </Row>
        ))}
        <Row label={t("Security alerts")} hint={t("Always on, to keep your account safe.")}>
          {(id) => <Switch id={id} checked disabled />}
        </Row>
      </Section>

      {push.available ? (
        <Section
          title={t("What reaches my phones")}
          hint={t("While Famora is closed, on every phone where you turned it on in the app's notification settings.")}
        >
          <Row
            label={t("Allow notifications on my phones")}
            hint={push.enabled ? undefined : t("Security alerts still come through.")}
          >
            {(id) => <Switch id={id} checked={push.enabled} onCheckedChange={(enabled) => changePush({ enabled }, { push: enabled })} />}
          </Row>
          {push.enabled ? (
            <>
              <Row label={t("On the lock screen")}>
                {(id) => (
                  <Choice<LockScreen>
                    id={id}
                    value={push.lockScreen}
                    options={LOCK_SCREENS}
                    labels={LOCK_SCREEN_LABELS}
                    onChange={(lockScreen) => changePush({ lockScreen }, { lockScreen })}
                  />
                )}
              </Row>
              <Row label={t("Family chat")}>
                {(id) => (
                  <Choice<ChatLevel>
                    id={id}
                    value={push.chat}
                    options={CHAT_LEVELS}
                    labels={CHAT_LEVEL_LABELS}
                    onChange={(chat) => changePush({ chat }, { pushChat: chat })}
                  />
                )}
              </Row>
              {CATEGORIES.map((category) => (
                <Row key={category} label={t(CATEGORY_LABELS[category])}>
                  {(id) => (
                    <Switch
                      id={id}
                      checked={push.categories[category]}
                      onCheckedChange={(enabled) =>
                        changePush(
                          { categories: { ...push.categories, [category]: enabled } },
                          { category, enabled, channel: "PUSH" },
                        )
                      }
                    />
                  )}
                </Row>
              ))}
            </>
          ) : null}
        </Section>
      ) : null}

      <Section
        title={t("Quiet hours")}
        hint={t("Famora stays silent. What you miss waits in your notifications. Security alerts still come through.")}
      >
        <Row label={t("Use quiet hours")}>
          {(id) => <Switch id={id} checked={settings.quiet.enabled} onCheckedChange={(enabled) => quiet({ enabled })} />}
        </Row>
        {settings.quiet.enabled ? (
          <>
            {(["start", "end"] as const).map((edge) => (
              <Row key={edge} label={edge === "start" ? t("From") : t("To")}>
                {(id) => (
                  <Input
                    id={id}
                    type="time"
                    className="w-32"
                    defaultValue={settings.quiet[edge]}
                    onBlur={(event) => {
                      const time = event.target.value.slice(0, 5);
                      if (time && time !== settings.quiet[edge]) quiet({ [edge]: time });
                    }}
                  />
                )}
              </Row>
            ))}
            <div className="space-y-2 px-4 py-3">
              <p className="text-sm">{t("On these days")}</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("On these days")}>
                {[1, 2, 3, 4, 5, 6, 0].map((index) => {
                  const on = settings.quiet.days.includes(index);
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-pressed={on}
                      aria-label={day(index, "long")}
                      // One day has to stay; the switch above turns it all off.
                      disabled={on && settings.quiet.days.length === 1}
                      onClick={() =>
                        quiet({ days: on ? settings.quiet.days.filter((entry) => entry !== index) : [...settings.quiet.days, index].sort() })
                      }
                      className={cn(
                        "h-9 min-w-11 rounded-full border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
                      )}
                    >
                      {day(index, "short")}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{t("A night belongs to the day it starts on.")}</p>
            </div>
            <Row label={t("Allow direct messages anyway")}>
              {(id) => <Switch id={id} checked={settings.quiet.allowDirect} onCheckedChange={(allowDirect) => quiet({ allowDirect })} />}
            </Row>
          </>
        ) : null}
      </Section>

      <Section title={t("Muted conversations")} hint={t("Mute a conversation from the bell at its top.")}>
        {settings.muted.length ? (
          settings.muted.map((conversation) => (
            <div key={conversation.id} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <div className="min-w-0 text-sm">
                <p className="truncate">{conversation.name}</p>
                <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                  {until(conversation.until)}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-label={t("Unmute {name}", { name: conversation.name })}
                onClick={() =>
                  run({ ...settings, muted: settings.muted.filter((row) => row.id !== conversation.id) }, () =>
                    setConversationMute(conversation.id, null),
                  )
                }
              >
                {t("Unmute")}
              </Button>
            </div>
          ))
        ) : (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t("No conversation is muted.")}</p>
        )}
      </Section>

      {settings.devices.length ? (
        <Section
          title={t("Devices")}
          hint={t("Where you use Famora. Removing one stops its notifications; it does not sign you out there.")}
        >
          {settings.devices.map((device) => (
            <div key={device.id} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <div className="min-w-0 text-sm">
                <p className="truncate">{device.name}</p>
                <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                  {[
                    device.lastSeen
                      ? t("Last used {time}", {
                          time: new Date(device.lastSeen).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
                        })
                      : null,
                    device.push ? t("Notifications on") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-label={t("Remove {name}", { name: device.name })}
                onClick={() =>
                  run({ ...settings, devices: settings.devices.filter((row) => row.id !== device.id) }, () =>
                    forgetMyDevice(device.id),
                  )
                }
              >
                {t("Remove")}
              </Button>
            </div>
          ))}
        </Section>
      ) : null}
    </div>
  );
}
