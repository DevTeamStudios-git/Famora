import React, { useState } from 'react';
import { View } from 'react-native';
import { useAction } from '../client';
import { AppText, BottomSheet, ListRow, useSnackbar } from '../components';
import { getLocale, t } from '../i18n';
import { space } from '../theme';
import { notifyError } from '../ui';
import { MUTE_CHOICES, MUTE_LABELS, type MuteChoice } from './common/settings';

export type Mute = { until: string | null } | null;
export const muteText = (mute: NonNullable<Mute>) =>
  mute.until
    ? t('Muted until {time}', {
        time: new Date(mute.until).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }),
      })
    : t('Muted until you turn it back on');

/** Silences one conversation, for this member only. */
export function MuteSheet({
  conversationId,
  mute,
  onClose,
  onChanged,
}: {
  conversationId: string;
  mute: Mute;
  onClose: () => void;
  onChanged: () => void;
}) {
  const action = useAction();
  const notify = useSnackbar();
  const [busy, setBusy] = useState(false);
  const choose = async (choice?: MuteChoice) => {
    setBusy(true);
    try {
      await action('notification-mute', conversationId, choice);
      notify({ message: choice ? t('Conversation muted') : t('Notifications are back on') });
      onChanged();
      onClose();
    } catch (problem) {
      setBusy(false);
      notifyError(problem);
    }
  };
  return (
    <BottomSheet title={t('Mute conversation')} closeLabel={t('Close')} onClose={onClose}>
      {mute ? (
        <AppText role="secondary" tone="muted">
          {muteText(mute)}
        </AppText>
      ) : null}
      <View style={{ marginHorizontal: -space.lg }}>
        {mute ? (
          <ListRow
            title={t('Unmute')}
            trailing={null}
            disabled={busy}
            testID="unmute"
            onPress={() => void choose()}
          />
        ) : (
          MUTE_CHOICES.map(choice => (
            <ListRow
              key={choice}
              title={t(MUTE_LABELS[choice])}
              trailing={null}
              disabled={busy}
              testID={`mute-${choice}`}
              onPress={() => void choose(choice)}
            />
          ))
        )}
      </View>
    </BottomSheet>
  );
}
