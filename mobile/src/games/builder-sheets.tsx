import React, { useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  OPTION_LABELS,
  SLIDE_FACTS,
  SLIDE_GROUPS,
  SLIDE_TYPES,
  dropBlankOptions,
  isChoice,
  takesAnswers,
  type AccentColor,
  type EditorQuestion,
  type SlideType,
} from '../builder';
import { t } from '../i18n';
import { Button, Label, Sheet, radius, styles, usePalette } from '../ui';
import { BottomSheet } from './builder-parts';
import { previewMedia, previewView } from './builder-slides';
import { HostStage, PlayerStage } from './live';
import { SlideMini } from './slides';
import { QuizIcon } from './icons';
import { Chip, IconAction } from './library';
import { ANSWER_ACCENTS, useLayout, usePlay } from './theme';
import type { HostView, ParticipantView } from './types';

// Sheets opened from both builder screens: question types, preview, reordering.

/** Picks a slide type, for a new slide or to change the current question. */
export function TypeSheet({
  title,
  value,
  testID,
  hasLeaderboard = false,
  onPick,
  onClose,
}: {
  title: string;
  value?: SlideType;
  testID: string;
  /** A quiz has one final leaderboard at most. */
  hasLeaderboard?: boolean;
  onPick: (type: SlideType) => void;
  onClose: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  // An existing question can only become something players still answer.
  const types = SLIDE_TYPES.filter(type => value === undefined || takesAnswers(type));
  return (
    <BottomSheet title={title} onClose={onClose}>
      <View style={{ gap: 12 }}>
        {SLIDE_GROUPS.map(group => {
          const members = types.filter(type => SLIDE_FACTS[type].group === group.id);
          if (!members.length) return null;
          return (
            <View key={group.id} style={{ gap: 6 }}>
              <Text accessibilityRole="header" style={{ color: c.muted, fontSize: 13 * c.fontScale, fontWeight: '600' }}>
                {t(group.label)}
              </Text>
              {members.map(type => {
                const { label, hint, scored } = SLIDE_FACTS[type];
                const taken = type === 'LEADERBOARD' && hasLeaderboard;
                const selected = value === type;
                return (
                  <Pressable
                    key={type}
                    accessibilityRole={value === undefined ? 'button' : 'radio'}
                    accessibilityState={{ disabled: taken, selected }}
                    accessibilityLabel={[t(label), scored ? t('Scored') : '', taken ? t('This quiz already has one.') : t(hint)].filter(Boolean).join(', ')}
                    disabled={taken}
                    testID={`${testID}-${type}`}
                    onPress={() => {
                      onPick(type);
                      onClose();
                    }}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      padding: 8,
                      borderRadius: radius.control,
                      borderWidth: selected ? 2 : 1,
                      borderColor: selected ? c.primary : c.line,
                      backgroundColor: pressed ? c.subtle : c.surface,
                      opacity: taken ? 0.5 : 1,
                    })}
                  >
                    <View style={{ borderRadius: 8, overflow: 'hidden', backgroundColor: c.subtle }}>
                      <SlideMini type={type} width={72} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={[styles.row, { gap: 8 }]}>
                        <Text style={{ color: c.text, fontSize: 15 * c.fontScale, fontWeight: '600' }}>{t(label)}</Text>
                        {scored ? <Text style={{ color: play.amber, fontSize: 12, fontWeight: '600' }}>{t('Scored')}</Text> : null}
                      </View>
                      <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>{taken ? t('This quiz already has one.') : t(hint)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          );
        })}
      </View>
    </BottomSheet>
  );
}

/** Walks through the quiz as players will see it. */
export function PreviewSheet({
  questions,
  start,
  accent,
  quizTitle,
  onClose,
}: {
  questions: EditorQuestion[];
  start: number;
  accent: AccentColor;
  quizTitle: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(start);
  return (
    <Sheet title={t('Preview')} onClose={onClose}>
      {isChoice(questions[index].type) ? (
        <QuestionPreview
          question={questions[index]}
          number={index + 1}
          total={questions.length}
          accent={accent}
        />
      ) : (
        <SlidePreview
          key={questions[index].key}
          question={questions[index]}
          index={index}
          total={questions.length}
          quizTitle={quizTitle}
        />
      )}
      {questions.length > 1 ? (
        <View style={[styles.row, { justifyContent: 'center' }]}>
          <Button secondary style={{ flex: 1 }} disabled={index === 0} onPress={() => setIndex(index - 1)}>
            {t('Previous')}
          </Button>
          <Button
            secondary
            style={{ flex: 1 }}
            testID="preview-next"
            disabled={index === questions.length - 1}
            onPress={() => setIndex(index + 1)}
          >
            {t('Next')}
          </Button>
        </View>
      ) : null}
    </Sheet>
  );
}

/** Any other slide, on the game's own host and player screens. */
function SlidePreview({ question, index, total, quizTitle }: { question: EditorQuestion; index: number; total: number; quizTitle: string }) {
  const [role, setRole] = useState<'HOST' | 'PARTICIPANT'>('PARTICIPANT');
  const [startedAt] = useState(Date.now);
  const view = previewView(question, index, total, quizTitle, role, startedAt);
  const media = previewMedia(question);
  return (
    <View testID="builder-preview-card" style={{ gap: 12 }}>
      <View style={styles.wrap}>
        <Chip label={t("Player's screen")} selected={role === 'PARTICIPANT'} onPress={() => setRole('PARTICIPANT')} />
        <Chip label={t("Host's screen")} selected={role === 'HOST'} testID="preview-host" onPress={() => setRole('HOST')} />
      </View>
      {role === 'HOST' ? (
        <HostStage view={view as HostView} media={media} now={Date.now} />
      ) : (
        <PlayerStage view={view as ParticipantView} media={media} now={Date.now} onSubmit={async () => true} />
      )}
    </View>
  );
}

/** What players will see for this question (without a timer running). */
function QuestionPreview({
  question,
  number,
  total,
  accent,
}: {
  question: EditorQuestion;
  number: number;
  total: number;
  accent: AccentColor;
}) {
  const play = usePlay();
  const { wide } = useLayout();
  // Optional answers left blank are not part of the game.
  const { options } = dropBlankOptions(question);
  return (
    <View
      testID="builder-preview-card"
      style={{ backgroundColor: play.stage, borderRadius: radius.panel, padding: 18, gap: 14 }}
    >
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={{ color: play.stageMuted, fontSize: 13 }}>
          {t('Slide {number} of {total}', { number, total })}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: play.stageRaised,
            borderRadius: 14,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <QuizIcon name="clock" color={play.stageText} size={16} />
          <Text style={{ color: play.stageText, fontWeight: '700' }}>{question.timeLimitSeconds}s</Text>
        </View>
      </View>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: play[accent] }} />
      <Text style={{ color: play.stageText, fontSize: 22, fontWeight: '700', lineHeight: 29 }}>
        {question.prompt || t('Your question appears here')}
      </Text>
      {question.imageUrl ? (
        <Image
          source={{ uri: question.imageUrl }}
          style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.control }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {question.type === 'MULTIPLE_SELECT' ? (
        <Text style={{ color: play.stageMuted, fontSize: 14 }}>{t('Select all that apply')}</Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {options.map((option, i) => (
          <View
            key={option.key}
            style={{
              width: wide || options.length > 2 ? '48%' : '100%',
              flexGrow: 1,
              minHeight: 64,
              borderRadius: 14,
              backgroundColor: play[ANSWER_ACCENTS[i % ANSWER_ACCENTS.length]],
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 14,
            }}
          >
            <Text style={{ color: play.onAccent, fontWeight: '800', fontSize: 16 }}>{OPTION_LABELS[i]}</Text>
            <Text style={{ color: play.onAccent, fontSize: 16, flex: 1 }}>
              {option.text || t('Answer {letter}', { letter: OPTION_LABELS[i] })}
            </Text>
            {/* Only here, for whoever writes the quiz: players never see it. */}
            {option.isCorrect ? (
              <Text
                accessibilityLabel={t('Correct answer')}
                style={{ color: play.onAccent, fontWeight: '800', fontSize: 18 }}
              >
                ✓
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      <Text style={{ color: play.stageMuted, fontSize: 13 }}>
        {question.points
          ? t('Worth up to {points} points', { points: question.points })
          : t('No points')}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Reordering: drag a handle, or use Move up / Move down
// ---------------------------------------------------------------------------

const ROW_HEIGHT = 64;

/** Where a row dragged by dy points would land. */
export const dropIndex = (from: number, dy: number, count: number) =>
  Math.max(0, Math.min(count - 1, from + Math.round(dy / ROW_HEIGHT)));

export function ReorderSheet({
  questions,
  onMove,
  onClose,
}: {
  questions: EditorQuestion[];
  onMove: (from: number, to: number) => void;
  onClose: () => void;
}) {
  const c = usePalette();
  // While a row is dragged the list itself stays put (moving native views
  // under a finger cancels the touch); the other rows slide out of the way,
  // and the order changes when the finger lifts.
  const [dragging, setDragging] = useState<{ from: number; to: number; dy: number } | null>(null);
  const offsetOf = (index: number) => {
    if (!dragging) return 0;
    const { from, to, dy } = dragging;
    if (index === from) return dy;
    if (index > from && index <= to) return -ROW_HEIGHT;
    if (index < from && index >= to) return ROW_HEIGHT;
    return 0;
  };
  return (
    <Modal animationType={c.reducedMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
        <View
          style={[
            styles.row,
            { paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.line },
          ]}
        >
          <Text style={{ flex: 1, fontSize: 22, color: c.text }}>{t('Reorder slides')}</Text>
          <Button quiet onPress={onClose} testID="reorder-done">
            {t('Done')}
          </Button>
        </View>
        <ScrollView scrollEnabled={!dragging} contentContainerStyle={{ padding: 16, gap: 0 }}>
          <Label muted style={{ marginBottom: 10 }}>
            {t('Drag a slide by its handle, or use the arrows.')}
          </Label>
          {questions.map((question, index) => (
            <DragRow
              key={question.key}
              question={question}
              index={index}
              count={questions.length}
              offset={offsetOf(index)}
              active={dragging?.from === index}
              onDrag={setDragging}
              onMove={onMove}
            />
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function DragRow({
  question,
  index,
  count,
  offset,
  active,
  onDrag,
  onMove,
}: {
  question: EditorQuestion;
  index: number;
  count: number;
  offset: number;
  active: boolean;
  onDrag: (drag: { from: number; to: number; dy: number } | null) => void;
  onMove: (from: number, to: number) => void;
}) {
  const c = usePalette();
  // The responder outlives renders: read the latest position through a ref.
  const latest = useRef({ index, count, onMove, onDrag });
  latest.current = { index, count, onMove, onDrag };
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const from = latest.current.index;
        latest.current.onDrag({ from, to: from, dy: 0 });
      },
      onPanResponderMove: (_, { dy }) => {
        const from = latest.current.index;
        latest.current.onDrag({ from, to: dropIndex(from, dy, latest.current.count), dy });
      },
      onPanResponderRelease: (_, { dy }) => {
        const from = latest.current.index;
        const to = dropIndex(from, dy, latest.current.count);
        latest.current.onDrag(null);
        if (to !== from) latest.current.onMove(from, to);
      },
      onPanResponderTerminate: () => latest.current.onDrag(null),
    }),
  ).current;

  const label = t('Slide {number}', { number: index + 1 });
  return (
    <View
      testID={`reorder-row-${index + 1}`}
      accessible
      accessibilityLabel={`${label}: ${question.prompt || t(SLIDE_FACTS[question.type].label)}`}
      accessibilityActions={[
        { name: 'moveUp', label: t('Move up') },
        { name: 'moveDown', label: t('Move down') },
      ]}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'moveUp') onMove(index, index - 1);
        if (event.nativeEvent.actionName === 'moveDown') onMove(index, index + 1);
      }}
      style={{
        height: ROW_HEIGHT - 6,
        marginBottom: 6,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderRadius: radius.control,
        borderWidth: 1,
        borderColor: active ? c.primary : c.line,
        backgroundColor: active ? c.tint : c.surface,
        paddingHorizontal: 6,
        zIndex: active ? 2 : 0,
        elevation: active ? 6 : 0,
        transform: [{ translateY: offset }],
      }}
    >
      <View
        {...responder.panHandlers}
        testID={`reorder-handle-${index + 1}`}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <QuizIcon name="grip" color={c.muted} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 * c.fontScale }}>{label}</Text>
        <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
          {question.prompt || t(SLIDE_FACTS[question.type].label)}
        </Text>
      </View>
      <IconAction compact icon="up" label={t('Move up')} disabled={index === 0} onPress={() => onMove(index, index - 1)} />
      <IconAction compact icon="down" label={t('Move down')} disabled={index === count - 1} onPress={() => onMove(index, index + 1)} />
    </View>
  );
}
