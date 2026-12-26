"use client";

// The editing panel for slides that aren't choice questions. Each type shows
// only what it has: no points on a poll, no answers on a picture.

import { useId } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, ImagePlus, Plus, Trash2, X } from "lucide-react";
import { useRef, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { FieldLabel, ImageField, Segmented } from "@/components/games/editor/fields";
import { OPTION_ACCENTS, addOption, moveItem, type EditorOption, type EditorQuestion } from "@/components/games/editor/model";
import { PinMap } from "@/components/games/live/slides/pin-map";
import { VideoField } from "@/components/games/editor/video-field";
import { TitleArt } from "@/components/games/live/slides/title-art";
import {
  CONTENT_LIMITS,
  COUNTDOWN_CHOICES,
  IMAGE_FITS,
  LEADERBOARD_SIZES,
  PIN_ASPECT_RANGE,
  PIN_RADII,
  SLIDE_BACKGROUNDS,
  TITLE_TEMPLATES,
  readContent,
  type SlideBackground,
  type SlideContent,
} from "@/lib/games/builder/slides";
import { MAX_OPTIONS, OPTION_LABELS } from "@/lib/games/constants";
import { translateIssue, type PublishIssue } from "@/lib/validation/games";
import { uploadQuizImage } from "@/server/actions/games";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type PanelProps = { question: EditorQuestion; issues: PublishIssue[]; onChange: (next: EditorQuestion) => void };

export function TextField({
  label,
  value,
  max,
  placeholder,
  hint,
  rows,
  problem,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  placeholder?: string;
  hint?: string;
  /** More than one line when set. */
  rows?: number;
  problem?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const props = {
    id,
    value,
    maxLength: max,
    placeholder,
    "aria-invalid": !!problem,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
  };
  return (
    <div className="space-y-2">
      <FieldLabel htmlFor={id} hint={value.length > max * 0.8 ? `${value.length}/${max}` : hint}>
        {label}
      </FieldLabel>
      {rows ? <Textarea {...props} rows={rows} className="resize-none" /> : <Input {...props} />}
      {problem ? <p className="text-[12.5px] text-warning">{problem}</p> : null}
    </div>
  );
}

export function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-1">
      <span>
        <span className="block text-[13.5px] font-medium">{label}</span>
        {hint ? <span className="block text-[12.5px] text-muted-foreground">{hint}</span> : null}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function Backgrounds({ value, onChange }: { value: SlideBackground; onChange: (value: SlideBackground) => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <FieldLabel>{t("Background colour")}</FieldLabel>
      <div role="radiogroup" aria-label={t("Background colour")} className="flex flex-wrap gap-2">
        {SLIDE_BACKGROUNDS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={value === color}
            aria-label={color === "stage" ? t("Night blue") : t(color)}
            data-accent={color === "stage" ? undefined : color}
            onClick={() => onChange(color)}
            className={cn(
              "size-10 rounded-full border-2 ring-offset-2 ring-offset-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              color === "stage" ? "bg-[var(--play-stage)]" : "bg-[var(--pa)]",
              value === color ? "border-card ring-2 ring-foreground" : "border-border",
            )}
          />
        ))}
      </div>
    </div>
  );
}

const setContent = (question: EditorQuestion, patch: object): EditorQuestion => ({ ...question, content: { ...question.content, ...patch } as SlideContent });

function TitlePanel({ question, issues, onChange }: PanelProps) {
  const t = useT();
  const c = readContent("TITLE", question.content);
  const set = (patch: Partial<typeof c>) => onChange(setContent(question, patch));
  const problem = issues.find((i) => i.field === "prompt");
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <FieldLabel>{t("Template")}</FieldLabel>
        <div role="radiogroup" aria-label={t("Template")} className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {TITLE_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              role="radio"
              aria-checked={c.template === template.id}
              onClick={() => set({ template: template.id, background: template.background })}
              className={cn(
                "flex flex-col overflow-hidden rounded-xl border-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                c.template === template.id ? "border-primary" : "border-border hover:border-primary/50",
              )}
            >
              <span
                data-accent={template.background === "stage" ? undefined : template.background}
                className={cn("flex justify-center py-2.5", template.background === "stage" ? "bg-[var(--play-stage)] text-[var(--play-stage-foreground)]" : "play-slide-accent")}
              >
                <TitleArt template={template.id} className="h-16 w-auto" />
              </span>
              <span className="block px-2.5 py-2 text-[12.5px] font-medium">{t(template.label)}</span>
            </button>
          ))}
        </div>
      </div>
      <TextField label={t("Title")} value={question.prompt} max={500} placeholder={t("The Great Family Quiz")} problem={problem && translateIssue(problem, t)} onChange={(prompt) => onChange({ ...question, prompt })} />
      <TextField label={t("Subtitle")} hint={t("Optional")} value={c.subtitle} max={CONTENT_LIMITS.subtitle} onChange={(subtitle) => set({ subtitle })} />
      <TextField label={t("Description")} hint={t("Optional")} rows={2} value={question.description} max={CONTENT_LIMITS.description} onChange={(description) => onChange({ ...question, description })} />
      <TextField label={t("Message for players")} hint={t("Optional")} placeholder={t("Get ready! The host starts soon.")} value={c.message} max={CONTENT_LIMITS.message} onChange={(message) => set({ message })} />
    </div>
  );
}

function ImagePanel({ question, issues, onChange }: PanelProps) {
  const t = useT();
  const c = readContent("IMAGE", question.content);
  const set = (patch: Partial<typeof c>) => onChange(setContent(question, patch));
  const problem = issues.find((i) => i.field === "media");
  return (
    <div className="space-y-5">
      <ImageField label={t("Image")} imageUrl={question.imageUrl} fit="contain" onChange={(image) => onChange({ ...question, imagePath: image?.path ?? null, imageUrl: image?.url ?? null })} />
      {problem ? <p className="text-[12.5px] text-warning">{translateIssue(problem, t)}</p> : null}
      <TextField label={t("Title")} hint={t("Optional")} value={question.prompt} max={500} onChange={(prompt) => onChange({ ...question, prompt })} />
      <TextField label={t("Caption")} hint={t("Optional")} value={c.caption} max={CONTENT_LIMITS.caption} onChange={(caption) => set({ caption })} />
      <TextField label={t("Description")} hint={t("Optional")} rows={2} value={question.description} max={CONTENT_LIMITS.description} onChange={(description) => onChange({ ...question, description })} />
      <TextField label={t("Credit")} hint={t("Optional")} placeholder={t("Photo by Grandpa")} value={c.attribution} max={CONTENT_LIMITS.attribution} onChange={(attribution) => set({ attribution })} />
    </div>
  );
}

function VideoPanel({ question, issues, onChange }: PanelProps) {
  const t = useT();
  const c = readContent("VIDEO", question.content);
  const problem = issues.find((i) => i.field === "media");
  return (
    <div className="space-y-5">
      <VideoField
        source={c.source}
        videoUrl={question.videoUrl ?? null}
        onChange={({ source, url, seconds }) => onChange({ ...setContent(question, { source, durationSeconds: seconds }), videoUrl: url })}
      />
      {problem ? <p className="text-[12.5px] text-warning">{translateIssue(problem, t)}</p> : null}
      <TextField label={t("Title")} hint={t("Optional")} value={question.prompt} max={500} onChange={(prompt) => onChange({ ...question, prompt })} />
      <TextField label={t("Description")} hint={t("Optional")} rows={2} value={question.description} max={CONTENT_LIMITS.description} onChange={(description) => onChange({ ...question, description })} />
    </div>
  );
}

function LeaderboardPanel({ question, onChange }: PanelProps) {
  const t = useT();
  return (
    <div className="space-y-5">
      <p className="text-[13.5px] text-muted-foreground">{t("Shows the real scores at the end of the game, with everyone's character. It always stays last.")}</p>
      <TextField label={t("Title")} hint={t("Optional")} placeholder={t("Final standings")} value={question.prompt} max={500} onChange={(prompt) => onChange({ ...question, prompt })} />
      <TextField label={t("Description")} hint={t("Optional")} rows={2} value={question.description} max={CONTENT_LIMITS.description} onChange={(description) => onChange({ ...question, description })} />
    </div>
  );
}

function MapPinPanel({ question, issues, onChange }: PanelProps) {
  const t = useT();
  const c = readContent("MAP_PIN", question.content);
  const set = (patch: Partial<typeof c>) => onChange(setContent(question, patch));
  const prompt = issues.find((i) => i.field === "prompt");
  const problem = issues.find((i) => i.field === "media" || i.field === "target");
  const size = useRef(1);
  const remember = (aspect: number) => {
    size.current = Math.min(PIN_ASPECT_RANGE.max, Math.max(PIN_ASPECT_RANGE.min, aspect || 1));
  };
  return (
    <div className="space-y-5">
      <TextField label={t("Question")} rows={2} value={question.prompt} max={500} placeholder={t("Where is Lake Geneva?")} problem={prompt && translateIssue(prompt, t)} onChange={(value) => onChange({ ...question, prompt: value })} />
      <TextField label={t("Description")} hint={t("Optional")} value={question.description} max={CONTENT_LIMITS.description} onChange={(description) => onChange({ ...question, description })} />
      {/* A new picture needs its spot marked again. */}
      <ImageField
        label={t("Map or picture")}
        imageUrl={question.imageUrl}
        fit="contain"
        onChange={(image) => onChange({ ...setContent(question, { target: null }), imagePath: image?.path ?? null, imageUrl: image?.url ?? null })}
      />
      {question.imageUrl ? (
        <div className="space-y-2">
          <FieldLabel hint={c.target ? undefined : t("Not marked yet")}>{t("Right spot")}</FieldLabel>
          <p className="text-[12.5px] text-muted-foreground">{t("Tap the picture where the answer is. Pins inside the circle score, and closer pins score more.")}</p>
          <PinMap
            src={question.imageUrl}
            label={t("Map or picture")}
            className="max-h-[52vh]"
            onSize={remember}
            onPick={(target) => set({ target, aspect: size.current })}
            circle={c.target ? { target: c.target, radius: c.radius } : undefined}
            markers={c.target ? [{ ...c.target, kind: "target", label: t("Right spot") }] : []}
          />
          <FieldLabel>{t("How close a pin must be")}</FieldLabel>
          <Segmented label={t("How close a pin must be")} size="sm" value={c.radius} onChange={(radius) => set({ radius })} options={PIN_RADII.map((r) => ({ value: r.value, label: t(r.label) }))} />
        </div>
      ) : null}
      {problem ? <p className="text-[12.5px] text-warning">{translateIssue(problem, t)}</p> : null}
    </div>
  );
}

// --- Polls and puzzles: a question with a list -------------------------------

function PieceImage({ option, letter, onChange }: { option: EditorOption; letter: string; onChange: (patch: Partial<EditorOption>) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="sr-only"
        aria-label={t("Picture for item {label}", { label: letter })}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          start(async () => {
            const form = new FormData();
            form.set("file", file);
            const result = await uploadQuizImage(form);
            if (!result.ok) return void toast.error(t(result.error));
            onChange({ imagePath: result.data.path, imageUrl: result.data.url });
          });
        }}
      />
      {option.imageUrl ? (
        <button type="button" onClick={() => onChange({ imagePath: null, imageUrl: null })} aria-label={t("Remove the picture from item {label}", { label: letter })} className="relative size-11 shrink-0 overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed Storage URL */}
          <img src={option.imageUrl} alt="" className="size-full object-cover" />
          <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
            <X className="size-4" aria-hidden />
          </span>
        </button>
      ) : (
        <Button type="button" variant="ghost" className="size-11 shrink-0 p-0" loading={pending} onClick={() => input.current?.click()} aria-label={t("Add a picture to item {label}", { label: letter })}>
          {pending ? null : <ImagePlus aria-hidden />}
        </Button>
      )}
    </>
  );
}

function OptionRow({ option, index, count, puzzle, onChange, onMove, onRemove }: { option: EditorOption; index: number; count: number; puzzle: boolean; onChange: (patch: Partial<EditorOption>) => void; onMove: (to: number) => void; onRemove: () => void }) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: option.key });
  const letter = puzzle ? String(index + 1) : OPTION_LABELS[index];
  const name = puzzle ? t("Item {label}", { label: letter }) : t("Choice {label}", { label: letter });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-accent={OPTION_ACCENTS[index]}
      className={cn("rounded-xl bg-[var(--pa-soft)] p-1.5", isDragging && "relative z-10 opacity-90")}
    >
      <div className="flex items-center gap-1.5">
        <button type="button" className="flex h-11 w-6 shrink-0 cursor-grab items-center justify-center text-muted-foreground" aria-label={t("Drag {name}", { name })} {...attributes} {...listeners}>
          <GripVertical className="size-4" aria-hidden />
        </button>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--pa)] text-[13px] font-semibold text-white dark:text-[#141c29]" aria-hidden>
          {letter}
        </span>
        <Input value={option.text} maxLength={200} aria-label={name} placeholder={name} onChange={(event) => onChange({ text: event.target.value })} className="h-10 min-w-0 flex-1 border-transparent bg-card text-[14px]" />
        {puzzle ? <PieceImage option={option} letter={letter} onChange={onChange} /> : null}
        <Button type="button" variant="ghost" size="iconSm" disabled={index === 0} onClick={() => onMove(index - 1)} aria-label={t("Move {name} up", { name })}>
          <ArrowUp aria-hidden />
        </Button>
        <Button type="button" variant="ghost" size="iconSm" disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label={t("Move {name} down", { name })}>
          <ArrowDown aria-hidden />
        </Button>
        {count > 2 ? (
          <Button type="button" variant="ghost" size="iconSm" onClick={onRemove} aria-label={t("Remove {name}", { name })}>
            <Trash2 aria-hidden />
          </Button>
        ) : null}
      </div>
      {puzzle ? (
        <Input
          value={option.description ?? ""}
          maxLength={CONTENT_LIMITS.itemDescription}
          aria-label={t("Detail for item {label}", { label: letter })}
          placeholder={t("Detail (optional)")}
          onChange={(event) => onChange({ description: event.target.value })}
          className="mt-1.5 ml-[3.9rem] h-8 w-[calc(100%-3.9rem)] border-transparent bg-card/70 text-[12.5px]"
        />
      ) : null}
    </li>
  );
}

function ListPanel({ question, issues, onChange }: PanelProps) {
  const t = useT();
  const puzzle = question.type === "PUZZLE";
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const move = (from: number, to: number) => onChange({ ...question, options: moveItem(question.options, from, to) });
  const prompt = issues.find((i) => i.field === "prompt");
  const others = issues.filter((i) => i.field === "options");
  return (
    <div className="space-y-5">
      <TextField
        label={puzzle ? t("Question") : t("Poll question")}
        rows={2}
        value={question.prompt}
        max={500}
        placeholder={puzzle ? t("Put these planets in order from the Sun") : t("Where should we go this summer?")}
        problem={prompt && translateIssue(prompt, t)}
        onChange={(value) => onChange({ ...question, prompt: value })}
      />
      <TextField label={t("Description")} hint={t("Optional")} value={question.description} max={CONTENT_LIMITS.description} onChange={(description) => onChange({ ...question, description })} />
      <fieldset className="space-y-2">
        <legend className="flex w-full items-baseline justify-between gap-2 text-[13px] font-medium">
          <span>{puzzle ? t("Items, in the right order") : t("Choices")}</span>
          <span className="text-[12px] font-normal text-muted-foreground">{puzzle ? t("Players get them mixed up") : t("No right answer")}</span>
        </legend>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const at = (id: string | number) => question.options.findIndex((o) => o.key === id);
            move(at(active.id), at(over.id));
          }}
        >
          <SortableContext items={question.options.map((o) => o.key)} strategy={verticalListSortingStrategy}>
            <ol className="space-y-2">
              {question.options.map((option, index) => (
                <OptionRow
                  key={option.key}
                  option={option}
                  index={index}
                  count={question.options.length}
                  puzzle={puzzle}
                  onMove={(to) => move(index, to)}
                  onChange={(patch) => onChange({ ...question, options: question.options.map((o) => (o.key === option.key ? { ...o, ...patch } : o)) })}
                  onRemove={() => onChange({ ...question, options: question.options.filter((o) => o.key !== option.key) })}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        {question.options.length < MAX_OPTIONS ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(addOption(question))}>
            <Plus aria-hidden /> {puzzle ? t("Add item") : t("Add choice")}
          </Button>
        ) : null}
        {others.map((issue) => (
          <p key={issue.messageKey ?? issue.message} className="text-[12.5px] text-warning">
            {translateIssue(issue, t)}
          </p>
        ))}
      </fieldset>
    </div>
  );
}

/** The centre pane for everything but choice questions. */
export function SlidePanel(props: PanelProps) {
  switch (props.question.type) {
    case "TITLE":
      return <TitlePanel {...props} />;
    case "IMAGE":
      return <ImagePanel {...props} />;
    case "VIDEO":
      return <VideoPanel {...props} />;
    case "LEADERBOARD":
      return <LeaderboardPanel {...props} />;
    case "MAP_PIN":
      return <MapPinPanel key={props.question.key} {...props} />;
    default:
      return <ListPanel {...props} />;
  }
}

/** The type's own switches, in the settings pane. */
export function SlideOptions({ question, onChange }: Omit<PanelProps, "issues">) {
  const t = useT();
  const set = (patch: object) => onChange(setContent(question, patch));
  switch (question.type) {
    case "TITLE": {
      const c = readContent("TITLE", question.content);
      return (
        <div className="space-y-5">
          <Backgrounds value={c.background} onChange={(background) => set({ background })} />
          <ImageField label={t("Background image")} imageUrl={question.imageUrl} onChange={(image) => onChange({ ...question, imagePath: image?.path ?? null, imageUrl: image?.url ?? null })} />
          <Toggle label={t("Show who's hosting")} checked={c.showHost} onChange={(showHost) => set({ showHost })} />
          <div className="space-y-2">
            <FieldLabel>{t("Countdown before the next slide")}</FieldLabel>
            <Segmented label={t("Countdown before the next slide")} size="sm" value={c.countdownSeconds} onChange={(countdownSeconds) => set({ countdownSeconds })} options={COUNTDOWN_CHOICES.map((s) => ({ value: s, label: s ? `${s}s` : t("None") }))} />
          </div>
        </div>
      );
    }
    case "IMAGE": {
      const c = readContent("IMAGE", question.content);
      return (
        <div className="space-y-5">
          <div className="space-y-2">
            <FieldLabel>{t("Layout")}</FieldLabel>
            <Segmented label={t("Layout")} size="sm" value={c.fit} onChange={(fit) => set({ fit })} options={IMAGE_FITS.map((f) => ({ value: f.id, label: t(f.label) }))} />
          </div>
          <Backgrounds value={c.background} onChange={(background) => set({ background })} />
          <Toggle label={t("Start with the caption hidden")} hint={t("You show it when you're ready.")} checked={c.captionHidden} onChange={(captionHidden) => set({ captionHidden })} />
        </div>
      );
    }
    case "VIDEO": {
      const c = readContent("VIDEO", question.content);
      return (
        <div className="space-y-3">
          <Toggle label={t("Start by itself")} hint={t("Otherwise you press Play.")} checked={c.autoplay} onChange={(autoplay) => set({ autoplay })} />
          <Toggle label={t("Everyone watches together")} hint={t("Players' videos follow yours.")} checked={c.hostControlled} onChange={(hostControlled) => set({ hostControlled })} />
          <Toggle label={t("Players see the video's controls")} checked={c.playerControls || !c.hostControlled} onChange={(playerControls) => set({ playerControls })} />
          <Toggle label={t("Next slide when it ends")} checked={c.advanceOnEnd} onChange={(advanceOnEnd) => set({ advanceOnEnd })} />
          <ImageField label={t("Thumbnail")} imageUrl={question.imageUrl} onChange={(image) => onChange({ ...question, imagePath: image?.path ?? null, imageUrl: image?.url ?? null })} />
        </div>
      );
    }
    case "POLL": {
      const c = readContent("POLL", question.content);
      return (
        <div className="space-y-3">
          <Toggle label={t("Allow several choices")} checked={c.multiple} onChange={(multiple) => set({ multiple })} />
          <Toggle label={t("Anonymous")} hint={c.anonymous ? t("Nobody sees who chose what.") : t("Only the host sees who chose what.")} checked={c.anonymous} onChange={(anonymous) => set({ anonymous })} />
          <Toggle label={t("Let players change their vote")} hint={t("Until you close the poll.")} checked={c.allowChange} onChange={(allowChange) => set({ allowChange })} />
          <Toggle label={t("Show votes on the host's screen as they come in")} checked={c.liveResults} onChange={(liveResults) => set({ liveResults })} />
        </div>
      );
    }
    case "LEADERBOARD": {
      const c = readContent("LEADERBOARD", question.content);
      return (
        <div className="space-y-4">
          <Toggle label={t("Reveal place by place")} hint={t("Third, second, then the winner.")} checked={c.stepByStep} onChange={(stepByStep) => set({ stepByStep })} />
          <Toggle label={t("Confetti")} checked={c.confetti} onChange={(confetti) => set({ confetti })} />
          <div className="space-y-2">
            <FieldLabel>{t("Players shown")}</FieldLabel>
            <Segmented label={t("Players shown")} size="sm" value={c.size} onChange={(size) => set({ size })} options={LEADERBOARD_SIZES.map((s) => ({ value: s, label: s ? t("Top {count}", { count: s }) : t("Everyone") }))} />
          </div>
        </div>
      );
    }
    default: {
      const c = readContent("SINGLE_CHOICE", question.content);
      return (
        <div className="space-y-3">
          <Toggle label={t("Speed bonus")} hint={t("Faster right answers earn more, if the game's scoring allows it.")} checked={c.speedBonus} onChange={(speedBonus) => set({ speedBonus })} />
          {question.type === "SINGLE_CHOICE" || question.type === "MULTIPLE_SELECT" ? (
            <Toggle label={t("Keep the answers in this order")} hint={t("Even when the host shuffles answers.")} checked={c.keepOrder} onChange={(keepOrder) => set({ keepOrder })} />
          ) : null}
        </div>
      );
    }
  }
}
