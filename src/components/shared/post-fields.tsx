"use client";

import { useId } from "react";

import { selectClass } from "@/components/shared/filters";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { DESCRIPTION_MAX, SHARED_CATEGORIES, SHARED_CATEGORY_LABELS, TAGS_MAX } from "@/lib/shared/config";
import { useT } from "@/lib/i18n/client";

export type Person = { id: string; name: string; avatarUrl: string | null };
export type PostSettings = {
  description: string;
  category: (typeof SHARED_CATEGORIES)[number];
  /** As typed: separated by commas. */
  tags: string;
  audience: "FAMILY" | "MEMBERS";
  memberIds: string[];
  allowDownload: boolean;
};
export const DEFAULT_SETTINGS: PostSettings = {
  description: "",
  category: "OTHER",
  tags: "",
  audience: "FAMILY",
  memberIds: [],
  allowDownload: true,
};
/** What the server actions take. */
export const toInput = (settings: PostSettings) => ({ ...settings, tags: settings.tags.split(",") });

export function PostFields({
  value,
  onChange,
  people,
  hasFiles,
}: {
  value: PostSettings;
  onChange: (value: PostSettings) => void;
  people: Person[];
  hasFiles: boolean;
}) {
  const t = useT();
  const id = useId();
  const set = (patch: Partial<PostSettings>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-description`}>{t("Description")}</Label>
        <Textarea
          id={`${id}-description`}
          value={value.description}
          maxLength={DESCRIPTION_MAX}
          rows={2}
          onChange={(event) => set({ description: event.target.value })}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-category`}>{t("Category")}</Label>
          <select
            id={`${id}-category`}
            value={value.category}
            onChange={(event) => set({ category: event.target.value as PostSettings["category"] })}
            className={`${selectClass} w-full`}
          >
            {SHARED_CATEGORIES.map((key) => (
              <option key={key} value={key}>
                {t(SHARED_CATEGORY_LABELS[key])}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-tags`}>{t("Tags")}</Label>
          <Input
            id={`${id}-tags`}
            value={value.tags}
            placeholder={t("Up to {count}, separated by commas", { count: TAGS_MAX })}
            onChange={(event) => set({ tags: event.target.value })}
          />
        </div>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("Who can see it")}</legend>
        {(["FAMILY", "MEMBERS"] as const).map((audience) => (
          <label key={audience} className="flex items-center gap-2.5 text-sm">
            <input
              type="radio"
              name={`${id}-audience`}
              checked={value.audience === audience}
              disabled={audience === "MEMBERS" && !people.length}
              onChange={() => set({ audience })}
              className="size-4 accent-primary"
            />
            {audience === "FAMILY" ? t("The whole family") : t("Only people I choose")}
          </label>
        ))}
        {value.audience === "MEMBERS" ? (
          <div className="ml-6.5 max-h-44 space-y-1 overflow-y-auto rounded-xl border p-2">
            {people.map((person) => (
              <label key={person.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                <input
                  type="checkbox"
                  checked={value.memberIds.includes(person.id)}
                  onChange={(event) =>
                    set({
                      memberIds: event.target.checked
                        ? [...value.memberIds, person.id]
                        : value.memberIds.filter((other) => other !== person.id),
                    })
                  }
                  className="size-4 accent-primary"
                />
                {person.name}
              </label>
            ))}
            <p className="px-2 pt-1 text-xs text-muted-foreground">
              {t("Nobody else will see it, not even the Family Chief.")}
            </p>
          </div>
        ) : null}
      </fieldset>
      {hasFiles ? (
        <SwitchRow
          label={t("Allow download")}
          note={t("When off, the button is hidden and others can't open Word, ODT or RTF files. Anyone who can preview a file can still copy it.")}
          checked={value.allowDownload}
          onChange={(allowDownload) => set({ allowDownload })}
        />
      ) : null}
    </div>
  );
}

export function SwitchRow({
  label,
  note,
  checked,
  onChange,
}: {
  label: string;
  note?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-0.5">
        <Label htmlFor={id}>{label}</Label>
        {note ? <p id={`${id}-note`} className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} aria-describedby={note ? `${id}-note` : undefined} />
    </div>
  );
}
