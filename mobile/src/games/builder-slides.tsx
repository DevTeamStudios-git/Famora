import React, { useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { useClient } from '../client';
import {
  CONTENT_LIMITS,
  COUNTDOWN_CHOICES,
  IMAGE_FITS,
  LEADERBOARD_SIZES,
  OPTION_LABELS,
  PIN_ASPECT_RANGE,
  PIN_RADII,
  SLIDE_BACKGROUNDS,
  TITLE_TEMPLATES,
  dropBlankOptions,
  isPresentation,
  isScored,
  moveItem,
  parseVideoUrl,
  readContent,
  translateIssue,
  watchUrl,
  withoutAnswer,
  type EditorQuestion,
  type PublishIssue,
  type SlideContent,
  type SlideState,
} from '../builder';
import { t } from '../i18n';
import { pickFile } from '../native';
import { Button, Label, Toggle, radius, styles, usePalette } from '../ui';
import { Field, tr, useImageUpload } from './builder-parts';
import { QuizIcon } from './icons';
import { PinMap } from './pin-map';
import { Chip, IconAction } from './library';
import { TitleArt } from './slides';
import { ANSWER_ACCENTS, usePlay } from './theme';
import type { HostView, ParticipantView, SlideMedia } from './types';

// What each slide type adds to the question editor. A type only shows what it
// has: no points on a poll, no answers on a picture.

type Change = (change: (question: EditorQuestion) => EditorQuestion) => void;
type PanelProps = { question: EditorQuestion; onChange: Change };

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const setContent = (onChange: Change) => (patch: object) =>
  onChange(q => ({ ...q, content: { ...q.content, ...patch } as SlideContent }));

function Choices<T extends string | number>({
  label,
  value,
  options,
  testID,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  testID?: string;
  onChange: (value: T) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map(option => (
          <Chip
            key={option.value}
            label={option.label}
            selected={value === option.value}
            testID={testID ? `${testID}-${option.value}` : undefined}
            onPress={() => onChange(option.value)}
          />
        ))}
      </View>
    </View>
  );
}

/** The words of a title, image, video or leaderboard slide (its title is the prompt box). */
export function SlideFields({ question, onChange }: PanelProps) {
  const c = usePalette();
  const play = usePlay();
  const set = setContent(onChange);
  const description = (
    <Field
      label={t('Description')}
      hint={t('Optional')}
      value={question.description}
      max={CONTENT_LIMITS.description}
      multiline
      onChange={text => onChange(q => ({ ...q, description: text }))}
    />
  );
  if (question.type === 'TITLE') {
    const content = readContent('TITLE', question.content);
    return (
      <>
        <Field
          label={t('Subtitle')}
          hint={t('Optional')}
          value={content.subtitle}
          max={CONTENT_LIMITS.subtitle}
          testID="slide-subtitle"
          onChange={subtitle => set({ subtitle })}
        />
        <View style={{ gap: 6 }}>
          <Label>{t('Template')}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={t('Template')}>
            {TITLE_TEMPLATES.map(template => {
              const selected = content.template === template.id;
              const stage = template.background === 'stage';
              return (
                <Pressable
                  key={template.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={t(template.label)}
                  testID={`slide-template-${template.id}`}
                  onPress={() => set({ template: template.id, background: template.background })}
                  style={{
                    width: '48%',
                    flexGrow: 1,
                    borderRadius: radius.control,
                    borderWidth: selected ? 3 : 1,
                    borderColor: selected ? c.primary : c.line,
                    overflow: 'hidden',
                    backgroundColor: c.surface,
                  }}
                >
                  <View style={{ alignItems: 'center', paddingVertical: 8, backgroundColor: stage ? play.stage : play[template.background] }}>
                    <TitleArt template={template.id} color={stage ? play.stageText : play.onAccent} height={54} />
                  </View>
                  <Text style={{ color: c.text, fontSize: 13 * c.fontScale, padding: 8 }}>{t(template.label)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {description}
        <Field
          label={t('Message for players')}
          hint={t('Optional')}
          placeholder={t('Get ready! The host starts soon.')}
          value={content.message}
          max={CONTENT_LIMITS.message}
          onChange={message => set({ message })}
        />
      </>
    );
  }
  if (question.type === 'IMAGE') {
    const content = readContent('IMAGE', question.content);
    return (
      <>
        <Field
          label={t('Caption')}
          hint={t('Optional')}
          value={content.caption}
          max={CONTENT_LIMITS.caption}
          testID="slide-caption"
          onChange={caption => set({ caption })}
        />
        {description}
        <Field
          label={t('Credit')}
          hint={t('Optional')}
          placeholder={t('Photo by Grandpa')}
          value={content.attribution}
          max={CONTENT_LIMITS.attribution}
          onChange={attribution => set({ attribution })}
        />
      </>
    );
  }
  return (
    <>
      {question.type === 'LEADERBOARD' ? (
        <Label muted>{t("Shows the real scores at the end of the game, with everyone's character. It always stays last.")}</Label>
      ) : null}
      {description}
    </>
  );
}

/** The type's own switches. */
export function SlideOptions({ question, onChange }: PanelProps) {
  const c = usePalette();
  const play = usePlay();
  const set = setContent(onChange);
  switch (question.type) {
    case 'TITLE':
    case 'IMAGE': {
      const title = question.type === 'TITLE' ? readContent('TITLE', question.content) : null;
      const image = question.type === 'IMAGE' ? readContent('IMAGE', question.content) : null;
      const background = (title ?? image)!.background;
      return (
        <View style={{ gap: 14 }}>
          {image ? (
            <Choices
              label={t('Layout')}
              value={image.fit}
              testID="slide-fit"
              options={IMAGE_FITS.map(f => ({ value: f.id, label: t(f.label) }))}
              onChange={fit => set({ fit })}
            />
          ) : null}
          <View style={{ gap: 6 }}>
            <Label>{t('Background colour')}</Label>
            <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t('Background colour')}>
              {SLIDE_BACKGROUNDS.map(color => (
                <Pressable
                  key={color}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: background === color }}
                  accessibilityLabel={color === 'stage' ? t('Night blue') : t(color)}
                  onPress={() => set({ background: color })}
                  style={{ width: 44, height: 44, borderRadius: 22, padding: 4, borderWidth: background === color ? 3 : 1, borderColor: background === color ? c.text : c.line }}
                >
                  <View style={{ flex: 1, borderRadius: 18, backgroundColor: color === 'stage' ? play.stage : play[color] }} />
                </Pressable>
              ))}
            </View>
          </View>
          {title ? (
            <>
              <Toggle label={t("Show who's hosting")} value={title.showHost} onChange={showHost => set({ showHost })} />
              <Choices
                label={t('Countdown before the next slide')}
                value={title.countdownSeconds}
                testID="slide-countdown"
                options={COUNTDOWN_CHOICES.map(s => ({ value: s, label: s ? `${s}s` : t('None') }))}
                onChange={countdownSeconds => set({ countdownSeconds })}
              />
            </>
          ) : null}
          {image ? (
            <Toggle label={t('Start with the caption hidden')} value={image.captionHidden} onChange={captionHidden => set({ captionHidden })} />
          ) : null}
        </View>
      );
    }
    case 'VIDEO': {
      const content = readContent('VIDEO', question.content);
      return (
        <View>
          <Toggle label={t('Start by itself')} value={content.autoplay} onChange={autoplay => set({ autoplay })} />
          <Toggle label={t('Everyone watches together')} value={content.hostControlled} onChange={hostControlled => set({ hostControlled })} />
          <Toggle
            label={t("Players see the video's controls")}
            value={content.playerControls || !content.hostControlled}
            onChange={playerControls => set({ playerControls })}
          />
          <Toggle label={t('Next slide when it ends')} value={content.advanceOnEnd} onChange={advanceOnEnd => set({ advanceOnEnd })} />
        </View>
      );
    }
    case 'POLL': {
      const content = readContent('POLL', question.content);
      return (
        <View>
          <Toggle label={t('Allow several choices')} value={content.multiple} onChange={multiple => set({ multiple })} />
          <Toggle label={t('Anonymous')} value={content.anonymous} onChange={anonymous => set({ anonymous })} />
          <Label muted style={{ fontSize: 13 }}>
            {content.anonymous ? t('Nobody sees who chose what.') : t('Only the host sees who chose what.')}
          </Label>
          <Toggle label={t('Let players change their vote')} value={content.allowChange} onChange={allowChange => set({ allowChange })} />
          <Toggle label={t("Show votes on the host's screen as they come in")} value={content.liveResults} onChange={liveResults => set({ liveResults })} />
        </View>
      );
    }
    case 'LEADERBOARD': {
      const content = readContent('LEADERBOARD', question.content);
      return (
        <View style={{ gap: 10 }}>
          <Toggle label={t('Reveal place by place')} value={content.stepByStep} onChange={stepByStep => set({ stepByStep })} />
          <Toggle label={t('Confetti')} value={content.confetti} onChange={confetti => set({ confetti })} />
          <Choices
            label={t('Players shown')}
            value={content.size}
            options={LEADERBOARD_SIZES.map(s => ({ value: s, label: s ? t('Top {count}', { count: s }) : t('Everyone') }))}
            onChange={size => set({ size })}
          />
        </View>
      );
    }
    default: {
      const content = readContent('SINGLE_CHOICE', question.content);
      return (
        <View>
          <Toggle label={t('Speed bonus')} value={content.speedBonus} onChange={speedBonus => set({ speedBonus })} />
          <Label muted style={{ fontSize: 13 }}>{t("Faster right answers earn more, if the game's scoring allows it.")}</Label>
          {question.type === 'SINGLE_CHOICE' || question.type === 'MULTIPLE_SELECT' ? (
            <Toggle label={t('Keep the answers in this order')} value={content.keepOrder} onChange={keepOrder => set({ keepOrder })} />
          ) : null}
        </View>
      );
    }
  }
}

/** A YouTube or Vimeo link, or a video uploaded to the family's storage. */
export function VideoSourceBox({ question, onChange, problem }: PanelProps & { problem?: PublishIssue }) {
  const { games } = useClient();
  const c = usePalette();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { source } = readContent('VIDEO', question.content);
  const save = (next: typeof source, videoUrl: string | null) =>
    onChange(q => ({
      ...q,
      videoUrl,
      content: { ...q.content, source: next, durationSeconds: null } as SlideContent,
    }));
  const applyLink = () => {
    const parsed = parseVideoUrl(link);
    if (!parsed) return setError(t("That isn't a YouTube or Vimeo video link."));
    setError('');
    setLink('');
    save(parsed, null);
  };
  const upload = async () => {
    setError('');
    setBusy(true);
    try {
      const file = await pickFile();
      if (!file) return;
      if (!/^video\/(mp4|webm)$/.test(file.type)) return setError(t('Use an MP4 or WebM video.'));
      if (!file.size || file.size > MAX_VIDEO_BYTES) return setError(t('Videos must be 50 MB or smaller.'));
      const video = await games.uploadVideo({ ...file, size: file.size });
      save({ kind: 'upload', path: video.path }, video.url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('The video could not be uploaded. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  const box = { gap: 10, padding: 14, borderRadius: radius.card, borderWidth: 1, borderColor: c.line, backgroundColor: c.subtle } as const;
  if (source)
    return (
      <View style={box} testID="slide-video-source">
        <View style={[styles.row, { gap: 10 }]}>
          <QuizIcon name="play" color={c.primary} />
          <Text numberOfLines={2} style={{ flex: 1, color: c.text, fontSize: 14 * c.fontScale }}>
            {watchUrl(source) ?? t('Uploaded video, private to your family')}
          </Text>
          <IconAction compact danger icon="trash" label={t('Remove')} onPress={() => save(null, null)} />
        </View>
      </View>
    );
  return (
    <View style={box}>
      <Field
        label={t('Video link')}
        hint={t('YouTube or Vimeo')}
        placeholder="https://youtu.be/…"
        value={link}
        max={500}
        testID="slide-video-link"
        onChange={setLink}
        onSubmit={applyLink}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button secondary disabled={!link.trim() || busy} testID="slide-video-use" onPress={applyLink}>
          {t('Use link')}
        </Button>
        <Button secondary disabled={busy} testID="slide-video-upload" onPress={() => void upload()}>
          {busy ? t('Uploading…') : t('Upload a video')}
        </Button>
      </View>
      <Label muted style={{ fontSize: 13 }}>{t('MP4 or WebM, up to 50 MB')}</Label>
      {error || problem ? (
        <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontSize: 13 * c.fontScale }}>
          {error || translateIssue(problem!, tr)}
        </Text>
      ) : null}
    </View>
  );
}

/** A puzzle's items in their right order. Tap one to edit it; the arrows move it. */
export function PuzzleItems({ question, onChange, onEdit }: PanelProps & { onEdit: (index: number) => void }) {
  const c = usePalette();
  const play = usePlay();
  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Label>{t('Items, in the right order')}</Label>
        <Label muted style={{ fontSize: 13 }}>{t('Players get them mixed up')}</Label>
      </View>
      {question.options.map((option, i) => {
        const accent = ANSWER_ACCENTS[i % ANSWER_ACCENTS.length];
        const name = t('Item {label}', { label: i + 1 });
        const move = (to: number) => onChange(q => ({ ...q, options: moveItem(q.options, i, to) }));
        return (
          <View key={option.key} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 60, borderRadius: radius.card, backgroundColor: play[`${accent}Soft`], paddingRight: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[name, option.text].filter(Boolean).join(', ')}
              testID={`puzzle-item-${i + 1}`}
              onPress={() => onEdit(i)}
              style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, opacity: pressed ? 0.7 : 1 })}
            >
              <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: play[accent] }}>
                <Text style={{ color: play.onAccent, fontWeight: '700' }}>{i + 1}</Text>
              </View>
              {option.imageUrl ? (
                <Image source={{ uri: option.imageUrl }} accessibilityIgnoresInvertColors style={{ width: 40, height: 40, borderRadius: 8 }} />
              ) : null}
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={{ color: option.text ? c.text : c.muted, fontSize: 16 * c.fontScale, fontWeight: '500' }}>
                  {option.text || (option.imageUrl ? t('Picture {label}', { label: i + 1 }) : name)}
                </Text>
                {option.description ? (
                  <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 * c.fontScale }}>{option.description}</Text>
                ) : null}
              </View>
            </Pressable>
            <IconAction compact icon="up" label={t('Move {name} up', { name })} testID={`puzzle-item-${i + 1}-up`} disabled={i === 0} onPress={() => move(i - 1)} />
            <IconAction compact icon="down" label={t('Move {name} down', { name })} disabled={i === question.options.length - 1} onPress={() => move(i + 1)} />
          </View>
        );
      })}
    </View>
  );
}

/** A puzzle item's extra detail and picture, inside its sheet. */
export function PuzzleItemFields({ question, index, onChange }: PanelProps & { index: number }) {
  const option = question.options[index];
  const patch = (values: Partial<typeof option>) =>
    onChange(q => ({ ...q, options: q.options.map(o => (o.key === option.key ? { ...o, ...values } : o)) }));
  const upload = useImageUpload(image => patch({ imagePath: image.path, imageUrl: image.url }));
  return (
    <>
      <Field
        label={t('Detail (optional)')}
        value={option.description ?? ''}
        max={CONTENT_LIMITS.itemDescription}
        onChange={description => patch({ description })}
      />
      <View style={[styles.row, { gap: 10 }]}>
        {option.imageUrl ? (
          <Image source={{ uri: option.imageUrl }} accessibilityIgnoresInvertColors style={{ width: 56, height: 56, borderRadius: 10 }} />
        ) : null}
        <Button secondary disabled={upload.busy} onPress={() => void upload.pick()}>
          {upload.busy ? t('Uploading…') : option.imageUrl ? t('Replace image') : t('Add image')}
        </Button>
        {option.imageUrl ? (
          <IconAction compact danger icon="trash" label={t('Remove image')} onPress={() => patch({ imagePath: null, imageUrl: null })} />
        ) : null}
      </View>
    </>
  );
}

/** A map pin slide's picture: tap it to mark the right spot. */
export function MapPinBox({
  question,
  onChange,
  onReplace,
  busy,
  problem,
}: PanelProps & { onReplace: () => void; busy: boolean; problem?: PublishIssue }) {
  const c = usePalette();
  const size = useRef(1);
  const content = readContent('MAP_PIN', question.content);
  const set = setContent(onChange);
  return (
    <View style={{ gap: 10 }}>
      <Label muted style={{ fontSize: 13 }}>
        {t('Tap the picture where the answer is. Pins inside the circle score, and closer pins score more.')}
      </Label>
      <PinMap
        testID="builder-map"
        uri={question.imageUrl!}
        label={t('Map or picture')}
        maxHeight={360}
        onSize={aspect => {
          size.current = Math.min(PIN_ASPECT_RANGE.max, Math.max(PIN_ASPECT_RANGE.min, aspect));
        }}
        onPick={target => set({ target, aspect: size.current })}
        circle={content.target ? { target: content.target, radius: content.radius } : undefined}
        markers={content.target ? [{ ...content.target, kind: 'target' }] : []}
      />
      <Choices
        label={t('How close a pin must be')}
        value={content.radius}
        testID="pin-radius"
        options={PIN_RADII.map(r => ({ value: r.value, label: t(r.label) }))}
        onChange={reach => set({ radius: reach })}
      />
      <View style={[styles.row, { gap: 10 }]}>
        <Button secondary disabled={busy} onPress={onReplace}>
          {busy ? t('Uploading…') : t('Replace image')}
        </Button>
        <IconAction
          compact
          danger
          icon="trash"
          label={t('Remove image')}
          onPress={() => onChange(q => ({ ...q, imagePath: null, imageUrl: null, content: { ...q.content, target: null } as SlideContent }))}
        />
      </View>
      {problem ? (
        <Label style={{ color: c.danger, fontSize: 13 }}>{translateIssue(problem, tr)}</Label>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Preview: the game's own screens, with sample players
// ---------------------------------------------------------------------------

const SAMPLE = ['Maya', 'Leo', 'Nana', 'Sam'].map((name, i) => ({
  participantId: `p${i}`,
  name,
  avatarToken: 'star-teal',
  avatar: null,
  avatarPath: null,
  status: 'ACTIVE' as const,
  isYou: i === 0,
  rank: i + 1,
  tied: false,
  change: null,
  score: 4200 - i * 800,
  correctCount: 4 - i,
  streak: 0,
}));

export const previewMedia = (question: EditorQuestion): SlideMedia & { loading: boolean } => ({
  url: question.imageUrl,
  videoUrl: question.videoUrl ?? null,
  optionUrls: Object.fromEntries(question.options.flatMap(o => (o.imageUrl ? [[o.key, o.imageUrl]] : []))),
  loading: false,
});

/** A made-up view of one slide. Nothing is saved and no game exists. */
export function previewView(
  slide: EditorQuestion,
  index: number,
  total: number,
  quizTitle: string,
  role: 'HOST' | 'PARTICIPANT',
  startedAt: number,
): HostView | ParticipantView {
  const question = dropBlankOptions(slide);
  const { type } = question;
  const options = question.options.map((o, i) => ({
    id: o.key,
    label: OPTION_LABELS[i],
    text: o.text || t('Answer {letter}', { letter: OPTION_LABELS[i] }),
    description: o.description || null,
    hasImage: !!o.imageUrl,
  }));
  const board = type === 'LEADERBOARD';
  const slideState: SlideState = board ? { podiumStep: 4 } : {};
  const base = {
    sessionId: 'preview',
    code: '',
    quizTitle,
    state: board ? ('LEADERBOARD' as const) : isPresentation(type) ? ('PRESENTING' as const) : ('QUESTION_ACTIVE' as const),
    stateVersion: 0,
    hostName: 'Alex',
    language: 'en',
    questionCount: total,
    slideCount: total,
    playerCount: SAMPLE.length,
    answeredCount: 0,
    players: SAMPLE,
    timing: {
      serverNow: new Date(startedAt).toISOString(),
      questionStartedAt: null,
      questionEndsAt: isPresentation(type) || board ? null : new Date(startedAt + question.timeLimitSeconds * 1000).toISOString(),
      phaseEndsAt: null,
      pausedAt: null,
    },
    question: {
      sessionQuestionId: question.key,
      index,
      total,
      number: isScored(type) ? index + 1 : null,
      type,
      prompt: question.prompt,
      description: question.description || null,
      content: withoutAnswer(type, question.content),
      imagePath: null,
      timeLimitSeconds: question.timeLimitSeconds,
      points: question.points,
      // Players never get a puzzle already solved.
      options: type === 'PUZZLE' ? [...options.slice(1), options[0]] : options,
    },
    slideState,
    reveal: null,
    standings: board ? SAMPLE : null,
    lobby: { locked: true, maxPlayers: 20, avatarsEnabled: true },
    settings: { nameMode: 'FAMILY' as const, language: 'en', maxPlayers: 20 },
  };
  if (role === 'HOST')
    return { ...base, role, isHost: false, canGoBack: false, leaderboardNext: false, liveVotes: null, identities: [] };
  return {
    ...base,
    role,
    canTakeOverHost: false,
    me: { ...SAMPLE[0], avatarEditable: false, submittedOptionIds: null, lastResult: null },
  };
}
