import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  MAX_POINTS,
  MAX_QUESTIONS,
  MAX_TIME_LIMIT_SECONDS,
  MIN_OPTIONS,
  MIN_POINTS,
  MIN_TIME_LIMIT_SECONDS,
  OPTION_LABELS,
  POINT_PRESETS,
  QUESTION_TYPE_LABELS,
  TEXT_LIMITS,
  TIMER_PRESETS,
  addOption,
  changeType,
  estimateQuizDurationSeconds,
  markCorrect,
  optionCountRange,
  removeOption,
  translateIssue,
  type EditorOption,
  type EditorQuestion,
  type EditorQuiz,
  type PublishIssue,
  type QuestionType,
} from '../builder';
import { t } from '../i18n';
import { Button, Label, radius, styles, usePalette } from '../ui';
import {
  BottomSheet,
  Field,
  MediaBox,
  MenuRow,
  PresetPicker,
  TopBar,
  tr,
  useImageUpload,
} from './builder-parts';
import { TypeSheet } from './builder-sheets';
import { QuizIcon } from './icons';
import { IconAction, minutesLabel } from './library';
import { ANSWER_ACCENTS, useLayout, usePlay } from './theme';

type OpenSheet = 'type' | 'add' | 'menu' | 'time' | 'points' | 'explanation' | { answer: number } | null;

const pointsLabel = (points: number) =>
  points === 0 ? t('No points') : points.toLocaleString();

/** True while the on-screen keyboard is open. */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return open;
}

/**
 * One question, filling the screen: image, time limit, question text and the
 * answers as big tiles, with every question of the quiz in a strip. Upright
 * phones stack all of it; tablets move the strip to the side; in landscape
 * the image sits beside the question.
 */
export function QuestionEditor({
  quiz,
  index,
  issues,
  showIssues,
  onChange,
  onDone,
  onSelect,
  onAdd,
  onDuplicate,
  onDelete,
  onReorder,
  onPreview,
}: {
  quiz: EditorQuiz;
  index: number;
  issues: PublishIssue[];
  showIssues: boolean;
  /** Changes this question, from its latest state. */
  onChange: (change: (question: EditorQuestion) => EditorQuestion) => void;
  onDone: () => void;
  onSelect: (key: string) => void;
  onAdd: (type: QuestionType) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReorder: () => void;
  onPreview: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const { wide, width, height } = useLayout();
  const insets = useSafeAreaInsets();
  const typing = useKeyboardOpen();
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const close = () => setSheet(null);
  const explanationInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const question = quiz.questions[index];
  const upload = useImageUpload(image =>
    onChange(q => ({ ...q, imagePath: image.path, imageUrl: image.url })),
  );
  const beside = wide && width > height;
  const full = quiz.questions.length >= MAX_QUESTIONS;
  const mine = showIssues ? issues.filter(i => i.questionIndex === index) : [];
  const promptProblem = mine.find(i => i.field === 'prompt');
  const estimate = minutesLabel(estimateQuizDurationSeconds(quiz.questions));

  const bar = (
    <TopBar>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('Question type')}, ${t(QUESTION_TYPE_LABELS[question.type])}`}
        testID="question-type"
        onPress={() => setSheet('type')}
        style={({ pressed }) => ({
          flexShrink: 1,
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 14,
          borderRadius: radius.control,
          borderWidth: 1,
          borderColor: c.inputLine,
          backgroundColor: pressed ? c.subtle : c.input,
        })}
      >
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, color: c.text, fontSize: 15 * c.fontScale, fontWeight: '500' }}
        >
          {t(QUESTION_TYPE_LABELS[question.type])}
        </Text>
        <QuizIcon name="chevron" color={c.muted} size={18} />
      </Pressable>
      <View style={{ flex: 1 }} />
      <View
        accessible
        accessibilityLabel={`${t('Estimated duration')}, ${estimate}`}
        style={[styles.row, { gap: 4 }]}
      >
        <QuizIcon name="clock" color={c.muted} size={16} />
        <Text style={{ color: c.muted, fontSize: 14 * c.fontScale }}>{estimate}</Text>
      </View>
      <IconAction compact icon="more" label={t('Question options')} testID="question-menu" onPress={() => setSheet('menu')} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Done')}
        testID="question-done"
        onPress={onDone}
        style={({ pressed }) => ({
          width: 48,
          height: 44,
          borderRadius: radius.control,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.primary,
          opacity: pressed ? 0.75 : 1,
        })}
      >
        <QuizIcon name="check" color={c.onPrimary} />
      </Pressable>
    </TopBar>
  );

  const media = (
    <MediaBox
      label={t('Question image')}
      url={question.imageUrl}
      busy={upload.busy}
      fit="contain"
      testID="question-image"
      style={beside ? { flex: 1, minHeight: 110 } : { flexGrow: 1, minHeight: 140, maxHeight: wide ? 420 : 300 }}
      onPick={upload.pick}
      onRemove={() => onChange(q => ({ ...q, imagePath: null, imageUrl: null }))}
    />
  );
  const time = (
    <View style={[styles.row, { justifyContent: 'space-between' }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('Time limit')}, ${question.timeLimitSeconds}s`}
        testID="question-time"
        onPress={() => setSheet('time')}
        style={({ pressed }) => ({
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 16,
          borderRadius: 22,
          backgroundColor: play.stageRaised,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <QuizIcon name="clock" color={play.stageText} size={18} />
        <Text style={{ color: play.stageText, fontSize: 16 * c.fontScale, fontWeight: '700' }}>
          {question.timeLimitSeconds}s
        </Text>
      </Pressable>
      {question.type === 'MULTIPLE_SELECT' ? (
        <Text style={{ flexShrink: 1, color: c.muted, fontSize: 13 * c.fontScale, textAlign: 'right' }}>
          {t('Tick every correct answer.')}
        </Text>
      ) : null}
    </View>
  );
  const prompt = (
    <View style={{ gap: 4 }}>
      <TextInput
        testID="question-prompt"
        accessibilityLabel={t('Question')}
        accessibilityHint={promptProblem ? translateIssue(promptProblem, tr) : undefined}
        value={question.prompt}
        maxLength={TEXT_LIMITS.prompt}
        multiline
        disableFullscreenUI
        placeholder={t('What would you like to ask?')}
        placeholderTextColor={c.muted}
        onChangeText={text => onChange(q => ({ ...q, prompt: text }))}
        style={{
          minHeight: 84,
          maxHeight: 190,
          borderRadius: radius.card,
          borderWidth: promptProblem ? 2 : 1,
          borderColor: promptProblem ? c.danger : c.inputLine,
          backgroundColor: c.input,
          color: c.text,
          paddingHorizontal: 16,
          paddingVertical: 12,
          fontSize: 19 * c.fontScale,
          fontWeight: '500',
          textAlign: 'center',
          textAlignVertical: 'center',
        }}
      />
      {question.prompt.length > TEXT_LIMITS.prompt * 0.8 ? (
        <Text style={{ alignSelf: 'flex-end', color: c.muted, fontSize: 12 }}>
          {question.prompt.length}/{TEXT_LIMITS.prompt}
        </Text>
      ) : null}
      {promptProblem ? <Problem issue={promptProblem} /> : null}
    </View>
  );
  const rows: EditorOption[][] = [];
  question.options.forEach((option, i) => (i % 2 ? rows[rows.length - 1].push(option) : rows.push([option])));
  const answers = (
    <View style={{ gap: 8 }}>
      {rows.map((row, r) => (
        <View key={row[0].key} style={{ flexDirection: 'row', gap: 8 }}>
          {row.map((option, i) => (
            <AnswerTile
              key={option.key}
              index={r * 2 + i}
              option={option}
              type={question.type}
              onPress={() =>
                question.type === 'TRUE_FALSE'
                  ? onChange(q => markCorrect(q, option.key))
                  : setSheet({ answer: r * 2 + i })
              }
              onCorrect={() => onChange(q => markCorrect(q, option.key))}
            />
          ))}
          {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
      {question.options.length < optionCountRange(question.type).max ? (
        <Button quiet testID="question-add-answer" onPress={() => onChange(addOption)}>
          {t('Add answer')}
        </Button>
      ) : null}
      {mine
        .filter(i => i.field === 'options' || i.field === 'correct')
        .map((issue, i) => (
          <Problem key={i} issue={issue} />
        ))}
    </View>
  );
  const strip = (
    <QuestionStrip
      quiz={quiz}
      index={index}
      issues={issues}
      vertical={wide}
      full={full}
      onSelect={onSelect}
      onAdd={() => setSheet('add')}
    />
  );

  return (
    <KeyboardAvoidingView
      behavior="padding"
      // The app's own safe area starts below the status bar.
      keyboardVerticalOffset={insets.top}
      style={{ flex: 1, backgroundColor: c.background }}
    >
      {bar}
      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
        {wide ? strip : null}
        {beside ? (
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <View style={{ flex: 4, padding: 12, gap: 10 }}>
              {media}
              {time}
            </View>
            {/* A ScrollView's own flexGrow would ignore this share of the width. */}
            <View style={{ flex: 6 }}>
              <ScrollView
                contentContainerStyle={{ padding: 12, paddingLeft: 0, gap: 10 }}
                keyboardShouldPersistTaps="handled"
              >
                {prompt}
                {answers}
              </ScrollView>
            </View>
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1, padding: 12, gap: 10 }}
            keyboardShouldPersistTaps="handled"
          >
            {media}
            {time}
            {prompt}
            {answers}
          </ScrollView>
        )}
        {/* While typing on a phone, the room goes to the question. */}
        {wide || typing ? null : strip}
      </View>

      {sheet === 'type' ? (
        <TypeSheet
          title={t('Question type')}
          value={question.type}
          testID="question-type"
          onPick={type => onChange(q => changeType(q, type, quiz.meta.language))}
          onClose={close}
        />
      ) : null}
      {sheet === 'add' ? (
        <TypeSheet title={t('Add question')} testID="add" onPick={onAdd} onClose={close} />
      ) : null}
      {sheet === 'time' ? (
        <BottomSheet title={t('Time limit')} onClose={close}>
          <PresetPicker
            value={question.timeLimitSeconds}
            presets={TIMER_PRESETS}
            format={value => `${value}s`}
            min={MIN_TIME_LIMIT_SECONDS}
            max={MAX_TIME_LIMIT_SECONDS}
            customLabel={t('Custom time limit in seconds')}
            testID="question-time"
            onChange={timeLimitSeconds => onChange(q => ({ ...q, timeLimitSeconds }))}
          />
        </BottomSheet>
      ) : null}
      {sheet === 'points' ? (
        <BottomSheet title={t('Points')} onClose={close}>
          <PresetPicker
            value={question.points}
            presets={POINT_PRESETS}
            format={pointsLabel}
            min={MIN_POINTS}
            max={MAX_POINTS}
            customLabel={t('Custom points')}
            testID="question-points"
            onChange={points => onChange(q => ({ ...q, points }))}
          />
        </BottomSheet>
      ) : null}
      {sheet === 'explanation' ? (
        <BottomSheet title={t('Explanation')} focus={explanationInput} onClose={close}>
          <Field
            label={t('Explanation')}
            hint={t('Shown after the reveal')}
            value={question.explanation}
            max={TEXT_LIMITS.explanation}
            multiline
            inputRef={explanationInput}
            testID="question-explanation"
            onChange={explanation => onChange(q => ({ ...q, explanation }))}
          />
        </BottomSheet>
      ) : null}
      {sheet === 'menu' ? (
        <BottomSheet
          title={t('Question {number} of {total}', { number: index + 1, total: quiz.questions.length })}
          onClose={close}
        >
          <View style={{ gap: 2 }}>
            <MenuRow
              icon="star"
              label={t('Points')}
              value={pointsLabel(question.points)}
              testID="menu-points"
              onPress={() => setSheet('points')}
            />
            <MenuRow
              icon="pencil"
              label={t('Explanation')}
              value={question.explanation || t('Optional')}
              testID="menu-explanation"
              onPress={() => setSheet('explanation')}
            />
            <MenuRow icon="eye" label={t('Preview')} testID="builder-preview" onPress={() => { close(); onPreview(); }} />
            {quiz.questions.length > 1 ? (
              <MenuRow
                icon="grip"
                label={t('Reorder questions')}
                testID="builder-reorder"
                onPress={() => { close(); onReorder(); }}
              />
            ) : null}
            <MenuRow
              icon="copy"
              label={t('Duplicate question')}
              disabled={full}
              testID="question-duplicate"
              onPress={() => { close(); onDuplicate(); }}
            />
            <MenuRow
              icon="trash"
              label={t('Delete question')}
              danger
              testID="question-delete"
              onPress={() => { close(); onDelete(); }}
            />
          </View>
        </BottomSheet>
      ) : null}
      {sheet && typeof sheet === 'object' && question.options[sheet.answer] ? (
        <AnswerSheet
          question={question}
          index={sheet.answer}
          onChange={onChange}
          onNext={() => setSheet({ answer: sheet.answer + 1 })}
          onClose={close}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

function Problem({ issue }: { issue: PublishIssue }) {
  const c = usePalette();
  return (
    <Text style={{ color: c.danger, fontSize: 13 * c.fontScale }}>{translateIssue(issue, tr)}</Text>
  );
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

/** One answer. Tapping it edits the text; the mark in its corner makes it correct. */
function AnswerTile({
  index,
  option,
  type,
  onPress,
  onCorrect,
}: {
  index: number;
  option: EditorOption;
  type: QuestionType;
  onPress: () => void;
  onCorrect: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const name = ANSWER_ACCENTS[index % ANSWER_ACCENTS.length];
  const letter = OPTION_LABELS[index];
  const optional = index >= MIN_OPTIONS;
  const blank = !option.text.trim();
  // An optional answer nobody filled in stays pale: it won't be in the game.
  const pale = blank && optional && !option.isCorrect;
  const ink = pale ? c.text : play.onAccent;
  const label = t('Answer {letter}', { letter });
  const fixed = type === 'TRUE_FALSE';
  return (
    <View
      style={{
        flex: 1,
        minHeight: 100,
        borderRadius: radius.card,
        borderWidth: pale ? 1 : 0,
        borderColor: play[name],
        backgroundColor: pale ? play[`${name}Soft`] : play[name],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          label,
          option.text,
          blank && optional ? t('Optional') : '',
          option.isCorrect ? t('Correct answer') : '',
        ]
          .filter(Boolean)
          .join(', ')}
        testID={`answer-${letter}`}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          paddingHorizontal: 12,
          paddingTop: 10,
          paddingBottom: 12,
          gap: 8,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <View
          style={{
            width: 28,
            height: 28,
            borderRadius: radius.chip,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pale ? play[name] : play.onAccent,
          }}
        >
          <Text style={{ color: pale ? play.onAccent : play[name], fontSize: 15, fontWeight: '800' }}>{letter}</Text>
        </View>
        <Text
          numberOfLines={4}
          style={{ color: ink, fontSize: 16 * c.fontScale, fontWeight: blank ? '400' : '600' }}
        >
          {blank ? (optional ? t('Optional') : label) : option.text}
        </Text>
      </Pressable>
      {pale ? null : (
        <Pressable
          accessibilityRole={type === 'MULTIPLE_SELECT' ? 'checkbox' : 'radio'}
          accessibilityState={{ checked: option.isCorrect }}
          accessibilityLabel={t('Answer {letter} is correct', { letter })}
          testID={`answer-${letter}-correct`}
          onPress={fixed ? onPress : onCorrect}
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: 48,
            height: 48,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: type === 'MULTIPLE_SELECT' ? 8 : 14,
              borderWidth: 2,
              borderColor: play.onAccent,
              backgroundColor: option.isCorrect ? play.onAccent : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {option.isCorrect ? <QuizIcon name="check" color={play[name]} size={20} /> : null}
          </View>
        </Pressable>
      )}
    </View>
  );
}

/** Edits one answer: its text, whether it is correct, or removes it. */
function AnswerSheet({
  question,
  index,
  onChange,
  onNext,
  onClose,
}: {
  question: EditorQuestion;
  index: number;
  onChange: (change: (question: EditorQuestion) => EditorQuestion) => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const c = usePalette();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const option = question.options[index];
  const letter = OPTION_LABELS[index];
  const label = t('Answer {letter}', { letter });
  // One answer is always correct here: the mark moves, it can't be cleared.
  const locked = question.type !== 'MULTIPLE_SELECT' && option.isCorrect;
  const last = index === question.options.length - 1;
  return (
    <BottomSheet title={label} focus={input} onClose={onClose}>
      <Field
        label={t('Answer text')}
        hint={index >= MIN_OPTIONS ? t('Optional') : undefined}
        value={option.text}
        max={TEXT_LIMITS.answer}
        inputRef={input}
        testID="answer-text"
        onChange={text =>
          onChange(q => ({
            ...q,
            options: q.options.map(o => (o.key === option.key ? { ...o, text } : o)),
          }))
        }
        onSubmit={last ? onClose : onNext}
      />
      <View style={{ gap: 2 }}>
        <View style={[styles.row, { minHeight: 48 }]}>
          <Label style={{ flex: 1 }}>{t('Correct answer')}</Label>
          <Switch
            testID="answer-correct"
            accessibilityLabel={t('Answer {letter} is correct', { letter })}
            value={option.isCorrect}
            disabled={locked}
            onValueChange={() => onChange(q => markCorrect(q, option.key))}
            trackColor={{ true: c.primary, false: c.line }}
            thumbColor={option.isCorrect ? c.onPrimary : c.muted}
            style={{ minHeight: 44, minWidth: 52 }}
          />
        </View>
        {locked ? (
          <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
            {t('To change it, mark another answer as correct.')}
          </Text>
        ) : null}
      </View>
      <View style={[styles.row, { flexWrap: 'wrap' }]}>
        {question.options.length > optionCountRange(question.type).min ? (
          <Button
            quiet
            danger
            testID="answer-remove"
            onPress={() => {
              onClose();
              onChange(q => removeOption(q, option.key));
            }}
          >
            {t('Remove answer {letter}', { letter })}
          </Button>
        ) : null}
        <View style={{ flex: 1 }} />
        {last ? null : (
          <Button secondary testID="answer-next" onPress={onNext}>
            {t('Next answer')}
          </Button>
        )}
      </View>
    </BottomSheet>
  );
}

// ---------------------------------------------------------------------------
// The strip of questions
// ---------------------------------------------------------------------------

const THUMB = { width: 92, height: 60, gap: 8 } as const;

/** Every question as a thumbnail, the current one outlined, and a button to add one. */
function QuestionStrip({
  quiz,
  index,
  issues,
  vertical,
  full,
  onSelect,
  onAdd,
}: {
  quiz: EditorQuiz;
  index: number;
  issues: PublishIssue[];
  vertical: boolean;
  full: boolean;
  onSelect: (key: string) => void;
  onAdd: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const flagged = new Set(issues.map(i => i.questionIndex));
  // Keep the current question in view, with the one before it peeking in.
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    const size = (vertical ? THUMB.height : THUMB.width) + THUMB.gap;
    const at = Math.max(0, (index - 1) * size);
    list.current?.scrollTo(vertical ? { y: at, animated: true } : { x: at, animated: true });
  }, [index, vertical, quiz.questions.length]);
  return (
    <View
      style={{
        flexDirection: vertical ? 'column' : 'row',
        alignItems: 'center',
        gap: 8,
        padding: 10,
        backgroundColor: c.surface,
        borderColor: c.line,
        borderTopWidth: vertical ? 0 : 1,
        borderRightWidth: vertical ? 1 : 0,
      }}
    >
      <ScrollView
        ref={list}
        horizontal={!vertical}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: THUMB.gap }}
        accessibilityLabel={t('Questions')}
      >
        {quiz.questions.map((q, i) => {
          const active = i === index;
          const warn = flagged.has(i);
          return (
            <Pressable
              key={q.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={[t('Question {number}', { number: i + 1 }), q.prompt, warn ? t('Needs attention') : '']
                .filter(Boolean)
                .join(', ')}
              testID={`builder-question-${i + 1}`}
              onPress={() => onSelect(q.key)}
              style={({ pressed }) => ({
                width: THUMB.width,
                height: THUMB.height,
                borderRadius: radius.control,
                borderWidth: active ? 3 : 1,
                borderColor: active ? c.primary : c.line,
                backgroundColor: c.subtle,
                overflow: 'hidden',
                padding: active ? 4 : 6,
                justifyContent: 'space-between',
                opacity: pressed ? 0.7 : 1,
              })}
            >
              {q.imageUrl ? (
                <Image
                  source={{ uri: q.imageUrl }}
                  style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
              ) : null}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <View style={{ borderRadius: 6, paddingHorizontal: 5, backgroundColor: c.surface }}>
                  <Text style={{ color: c.text, fontSize: 13, fontWeight: '700' }}>{i + 1}</Text>
                </View>
                {warn ? (
                  <View style={{ borderRadius: 9, backgroundColor: c.surface }}>
                    <QuizIcon name="alert" color={play.amber} size={18} />
                  </View>
                ) : null}
              </View>
              {/* A tiny version of the answers. */}
              <View style={{ flexDirection: 'row', gap: 3 }}>
                {q.options.map((o, n) => (
                  <View
                    key={o.key}
                    style={{
                      flex: 1,
                      height: 8,
                      borderRadius: 3,
                      backgroundColor: play[ANSWER_ACCENTS[n % ANSWER_ACCENTS.length]],
                      opacity: o.text.trim() ? 1 : 0.3,
                    }}
                  />
                ))}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Add question')}
        accessibilityState={{ disabled: full }}
        disabled={full}
        testID="builder-add"
        onPress={onAdd}
        style={({ pressed }) => ({
          width: vertical ? THUMB.width : 56,
          height: vertical ? 48 : THUMB.height,
          borderRadius: radius.control,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.primary,
          opacity: full ? 0.4 : pressed ? 0.75 : 1,
        })}
      >
        <QuizIcon name="plus" color={c.onPrimary} size={24} />
      </Pressable>
    </View>
  );
}
