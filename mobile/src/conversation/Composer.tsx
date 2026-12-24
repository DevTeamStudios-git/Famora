import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { AppText, IconButton, ListGroup, ListRow, TextField } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import { duration } from '../labels';
import { startRecording, stopRecording } from '../native';
import { CONTENT_WIDTH, space, TARGET, usePalette } from '../theme';
import type { PickedFile } from '../types';
import { notifyError } from '../ui';
import {
  insertMention,
  mentionMatches,
  mentionQuery,
  type Mentionable,
} from './common/mentions';

/** The phone stops by itself at two minutes; stopping first keeps the file. */
const LONGEST = 118;

type Voice =
  | { state: 'recording'; startedAt: number }
  /** Stopped, waiting to be sent or dropped. */
  | { state: 'held'; clip: PickedFile; seconds: number };

/** One row to write in: attach, the text, then a microphone or send. */
export function Composer({
  placeholder,
  value,
  onChangeText,
  onSend,
  busy,
  ready = Boolean(value.trim()),
  waiting = false,
  onAttach,
  attachDisabled = false,
  onRecord,
  onVoice,
  people = [],
  children,
}: {
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  onSend: () => void;
  busy: boolean;
  /** Whether there is something to send. */
  ready?: boolean;
  /** Files are still uploading, or need the member first. */
  waiting?: boolean;
  onAttach?: () => void;
  attachDisabled?: boolean;
  /** Just before the microphone opens, to silence what is playing. */
  onRecord?: () => void;
  /** Sends a recording and says whether it went through. */
  onVoice?: (clip: PickedFile) => Promise<boolean>;
  /** Who can be named with @. */
  people?: Mentionable[];
  /** Above the row: the message being answered, chosen files. */
  children?: React.ReactNode;
}) {
  const c = usePalette();
  const [voice, setVoice] = useState<Voice | null>(null);
  const [seconds, setSeconds] = useState(0);
  const alive = useRef(true);
  const working = useRef(false);
  /** Whether the phone is recording right now. */
  const running = useRef(false);
  // The names offered while someone types after an "@".
  const [cursor, setCursor] = useState(0);
  /** Where the cursor has to go after a name was put in. */
  const [placed, setPlaced] = useState<number | null>(null);
  const asked = mentionQuery(value, Math.min(cursor, value.length));
  const offered = asked && !voice ? mentionMatches(asked.query, people) : [];
  const mention = (name: string) => {
    if (!asked) return;
    const next = insertMention(value, cursor, asked.start, name);
    onChangeText(next.text);
    setCursor(next.cursor);
    setPlaced(next.cursor);
  };
  const recording = voice?.state === 'recording';
  const startedAt = voice?.state === 'recording' ? voice.startedAt : 0;

  const stop = () => {
    running.current = false;
    return stopRecording();
  };
  /** Runs one step at a time: the recorder cannot start and stop at once. */
  const step = async (work: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    try {
      await work();
    } catch (problem) {
      if (alive.current) setVoice(null);
      notifyError(problem);
    } finally {
      working.current = false;
    }
  };
  const start = () =>
    step(async () => {
      onRecord?.();
      await startRecording();
      // Left the screen while Android was asking about the microphone.
      if (!alive.current) {
        await stopRecording().catch(() => {});
        return;
      }
      running.current = true;
      setSeconds(0);
      setVoice({ state: 'recording', startedAt: Date.now() });
    });
  const hold = () =>
    step(async () => {
      const clip = await stop();
      if (alive.current)
        setVoice(clip ? { state: 'held', clip, seconds: (clip.durationMs ?? 0) / 1000 } : null);
    });
  const cancel = () =>
    step(async () => {
      setVoice(null);
      // Stopping within the first moment is reported as an error. It is gone anyway.
      if (recording) await stop().catch(() => {});
    });
  const sendVoice = () =>
    step(async () => {
      if (!voice || !onVoice) return;
      const clip = voice.state === 'held' ? voice.clip : await stop();
      setVoice(null);
      if (clip && !(await onVoice(clip)) && alive.current)
        // Keep it: a recording cannot be typed again.
        setVoice({ state: 'held', clip, seconds: (clip.durationMs ?? 0) / 1000 });
    });

  const holdNow = useRef(hold);
  useEffect(() => {
    holdNow.current = hold;
  });
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      const passed = (Date.now() - startedAt) / 1000;
      setSeconds(passed);
      if (passed >= LONGEST) void holdNow.current();
    }, 500);
    return () => clearInterval(timer);
  }, [recording, startedAt]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (running.current) void stopRecording().catch(() => {});
    };
  }, []);

  const shown = voice?.state === 'held' ? voice.seconds : seconds;
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.surface }}>
      <View
        style={{
          width: '100%',
          maxWidth: CONTENT_WIDTH,
          alignSelf: 'center',
          padding: space.sm,
          gap: space.sm,
        }}
      >
        {children}
        {offered.length ? (
          <View accessibilityLabel={t('Mention someone')}>
            <ListGroup>
              {offered.map(person => (
                <ListRow
                  key={person.memberId}
                  title={`@${person.name}`}
                  trailing={null}
                  testID={`mention-${person.memberId}`}
                  onPress={() => mention(person.name)}
                />
              ))}
            </ListGroup>
          </View>
        ) : null}
        {voice ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <IconButton
              icon="trash"
              label={t('Discard recording')}
              testID="voice-cancel"
              onPress={() => {
                void cancel();
              }}
            />
            <View
              accessible
              accessibilityLabel={`${recording ? t('Recording…') : t('Voice message')}, ${duration(shown)}`}
              style={{ flex: 1, minHeight: TARGET, flexDirection: 'row', alignItems: 'center', gap: space.sm }}
            >
              <Icon name={recording ? 'dot' : 'mic'} color={recording ? c.danger : c.muted} />
              <AppText style={{ fontVariant: ['tabular-nums'] }}>{duration(shown)}</AppText>
              <AppText role="secondary" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                {recording ? t('Recording…') : t('Voice message')}
              </AppText>
            </View>
            <IconButton
              filled
              icon="send"
              label={t('Send')}
              testID="voice-send"
              disabled={busy}
              onPress={() => {
                void sendVoice();
              }}
            />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs }}>
            {onAttach ? (
              <IconButton
                icon="attach"
                label={t('Attach a file')}
                disabled={busy || attachDisabled}
                onPress={onAttach}
              />
            ) : null}
            <View style={{ flex: 1 }}>
              <TextField
                placeholder={placeholder}
                value={value}
                onChangeText={onChangeText}
                selection={placed === null ? undefined : { start: placed, end: placed }}
                onSelectionChange={({ nativeEvent }) => {
                  setCursor(nativeEvent.selection.end);
                  setPlaced(null);
                }}
                growTo={5}
              />
            </View>
            {ready || !onVoice ? (
              <IconButton
                filled
                icon="send"
                label={t('Send')}
                testID="send"
                disabled={busy || !ready || waiting}
                onPress={onSend}
              />
            ) : (
              <IconButton
                icon="mic"
                label={t('Record voice message')}
                testID="voice-start"
                disabled={busy}
                onPress={() => {
                  void start();
                }}
              />
            )}
          </View>
        )}
      </View>
    </View>
  );
}
