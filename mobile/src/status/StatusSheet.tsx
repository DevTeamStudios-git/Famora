import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppText, BottomSheet, Button, Chip, ListRow, TextField } from '../components';
import { getLocale, t } from '../i18n';
import { radius, space, TARGET, usePalette } from '../theme';
import { notifyError } from '../ui';
import {
  CLEAR_LABELS,
  MODE_HINTS,
  STATUS_EMOJI,
  STATUS_LABELS,
  STATUS_MESSAGE_LIMIT,
  STATUS_MODES,
  statusLine,
  type ClearChoice,
  type MyStatus,
  type StatusChoice,
} from './common/status';
import { useStatuses } from './context';
import { StatusDot } from './StatusDot';

function untilLabel(iso: string) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString(getLocale(), { hour: 'numeric', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' })}, ${time}`;
}

/** Shows my status and opens the sheet that changes it. */
export function MyStatusRow() {
  const { statuses } = useStatuses();
  const [open, setOpen] = useState(false);
  if (!statuses) return null;
  const { me } = statuses;
  return (
    <>
      <ListRow
        testID="settings-status"
        title={t('Your status')}
        detail={statusLine(t(STATUS_LABELS[me.state]), me)}
        leading={
          <View style={{ width: 42, alignItems: 'center' }}>
            <StatusDot state={me.state} size={20} />
          </View>
        }
        onPress={() => setOpen(true)}
      />
      {open ? <StatusSheet me={me} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function StatusSheet({ me: current, onClose }: { me: MyStatus; onClose: () => void }) {
  const c = usePalette();
  const { choose } = useStatuses();
  // What was set when the sheet opened: a beat must not change the form.
  const [me] = useState(current);
  const [mode, setMode] = useState(me.mode);
  const [emoji, setEmoji] = useState(me.emoji);
  const [message, setMessage] = useState(me.message ?? '');
  const [clear, setClear] = useState<ClearChoice>(me.clearsAt ? 'keep' : 'never');
  const [busy, setBusy] = useState(false);
  const plain = mode === 'AUTOMATIC' && !emoji && !message.trim();
  const isSet = me.mode !== 'AUTOMATIC' || Boolean(me.emoji || me.message);
  const save = async (choice: StatusChoice) => {
    setBusy(true);
    try {
      await choose(choice);
      onClose();
    } catch (problem) {
      notifyError(problem);
      setBusy(false);
    }
  };
  const emojis: string[] = [...STATUS_EMOJI];
  if (me.emoji && !emojis.includes(me.emoji)) emojis.unshift(me.emoji);
  const times: { value: ClearChoice; label: string }[] = [
    ...(me.clearsAt
      ? [{ value: 'keep' as const, label: t('At {time}', { time: untilLabel(me.clearsAt) }) }]
      : []),
    ...Object.entries(CLEAR_LABELS).map(([value, label]) => ({
      value: value as ClearChoice,
      label: t(label),
    })),
  ];
  return (
    <BottomSheet title={t('Your status')} closeLabel={t('Cancel')} onClose={onClose}>
      <AppText role="secondary" tone="muted">
        {current.shared
          ? t('Your family sees it next to your name.')
          : current.hiddenAdmins
            ? t('Other members always see you as offline. Only Hidden Admins can see this status.')
            : t('Other members always see you as offline. Only you can see this status.')}
      </AppText>
      <View style={{ marginHorizontal: -space.lg }}>
        {STATUS_MODES.map(option => (
          <ListRow
            key={option}
            testID={`status-mode-${option}`}
            title={t(STATUS_LABELS[option])}
            detail={t(MODE_HINTS[option])}
            leading={<StatusDot state={option === 'AUTOMATIC' ? 'ONLINE' : option} size={18} />}
            selected={mode === option}
            onPress={() => setMode(option)}
          />
        ))}
      </View>
      <TextField
        testID="status-message"
        label={t('Message (optional)')}
        hint={`${message.length}/${STATUS_MESSAGE_LIMIT}`}
        value={message}
        maxLength={STATUS_MESSAGE_LIMIT}
        placeholder={t('e.g. Studying until dinner')}
        onChangeText={setMessage}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {emojis.map(entry => (
          <Pressable
            key={entry}
            testID={`status-emoji-${entry}`}
            accessibilityRole="button"
            accessibilityLabel={t('Emoji {emoji}', { emoji: entry })}
            accessibilityState={{ selected: emoji === entry }}
            onPress={() => setEmoji(emoji === entry ? null : entry)}
            style={({ pressed }) => ({
              width: TARGET,
              height: TARGET,
              borderRadius: radius.control,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: emoji === entry || pressed ? c.tint : 'transparent',
              borderWidth: 1,
              borderColor: emoji === entry ? c.primary : 'transparent',
            })}
          >
            <AppText role="title" allowFontScaling={false}>
              {entry}
            </AppText>
          </Pressable>
        ))}
      </View>
      {plain ? null : (
        <View>
          <AppText role="secondary">{t('Clear it')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
            {times.map(option => (
              <Chip
                key={option.value}
                testID={`status-clear-${option.value}`}
                label={option.label}
                selected={clear === option.value}
                onPress={() => setClear(option.value)}
              />
            ))}
          </View>
        </View>
      )}
      <Button
        testID="status-save"
        disabled={busy}
        onPress={() => {
          void save({ mode, emoji, message, clear: plain ? 'never' : clear });
        }}
      >
        {busy ? t('Saving…') : t('Save status')}
      </Button>
      {isSet ? (
        <Button
          variant="text"
          testID="status-reset"
          disabled={busy}
          onPress={() => {
            void save({ mode: 'AUTOMATIC', emoji: null, message: null, clear: 'never' });
          }}
        >
          {t('Clear status')}
        </Button>
      ) : null}
    </BottomSheet>
  );
}
