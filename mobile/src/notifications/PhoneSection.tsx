import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { useAction, useClient } from '../client';
import { AppText, Button, ListGroup, ListRow, SectionHeader, SwitchRow } from '../components';
import { t } from '../i18n';
import { pushNative } from '../native';
import { installId } from '../status/device';
import { space } from '../theme';
import { notifyError } from '../ui';
import { askPermission, changeAlerts, choosePhone, lookAtPhone, usePhone } from './phone';

/** Asks for the permission in our own words first; Android only asks twice. */
const explain = () =>
  new Promise<boolean>(resolve =>
    Alert.alert(
      t('Notifications on this phone'),
      t('Famora can tell you about messages, events and family news while it is closed. Android will now ask you to allow this.'),
      [
        { text: t('Not now'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('Continue'), onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );

/** What only counts for the phone in someone's hand. */
export function PhoneSection({ onChange }: { onChange: () => Promise<unknown> }) {
  const { session } = useClient();
  const action = useAction();
  const userId = session?.user.id;
  const { state, wish } = usePhone();
  const asking = useRef(false);
  const [test, setTest] = useState<'sending' | 'sent' | null>(null);
  useEffect(() => {
    void lookAtPhone();
    // Back from Android's settings, the permission may be another.
    const app = AppState.addEventListener('change', next => {
      if (next === 'active') void lookAtPhone();
    });
    return () => app.remove();
  }, []);
  if (!state?.supported || !userId) return null;

  const pending = wish?.userId === userId ? wish : null;
  // The switch follows the finger. It is never greyed out: a second tap takes the first one back.
  const on = pending ? pending.on : state.user === userId;
  const ready = on && !pending && state.allowed;
  const toggle = async (next: boolean) => {
    if (asking.current) return;
    if (next && !state.allowed) {
      asking.current = true;
      try {
        if (!(await explain())) return;
        // Still turned on when refused: it works as soon as Android allows it.
        await askPermission();
        await lookAtPhone();
      } finally {
        asking.current = false;
      }
    }
    setTest(null);
    await choosePhone(userId, next, action);
    await onChange();
  };
  const sendTest = async () => {
    setTest('sending');
    try {
      await action('notification-test', undefined, await installId());
      setTest('sent');
    } catch (problem) {
      setTest(null);
      notifyError(problem);
    }
  };
  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title={t('This phone')} />
      <ListGroup>
        <SwitchRow
          testID="phone-push"
          title={t('Notify me while Famora is closed')}
          detail={pending?.on ? t('Turning on… This can take a few seconds.') : undefined}
          value={on}
          onChange={next => void toggle(next).catch(notifyError)}
        />
        {ready ? (
          <SwitchRow
            testID="phone-sound"
            title={t('Sound')}
            value={state.sound}
            onChange={sound => void changeAlerts({ sound }).catch(notifyError)}
          />
        ) : null}
        {ready ? (
          <SwitchRow
            testID="phone-vibrate"
            title={t('Vibration')}
            value={state.vibrate}
            onChange={vibrate => void changeAlerts({ vibrate }).catch(notifyError)}
          />
        ) : null}
        {ready ? (
          <ListRow
            testID="phone-test"
            title={t('Send a test notification')}
            detail={
              test === 'sending'
                ? t('Sending…')
                : test === 'sent'
                ? t('Sent. It should appear within a few seconds.')
                : undefined
            }
            disabled={test === 'sending'}
            onPress={() => void sendTest()}
          />
        ) : null}
        {ready ? (
          <ListRow
            testID="phone-settings"
            title={t('More options in Android settings')}
            onPress={() => void pushNative.openSettings().catch(notifyError)}
          />
        ) : null}
      </ListGroup>
      {on && !pending && !state.allowed ? (
        <View style={{ gap: space.sm }}>
          <AppText role="secondary" tone="danger">
            {t('Android is blocking notifications from Famora. Allow them in the settings of this phone.')}
          </AppText>
          <Button
            variant="tonal"
            testID="phone-allow"
            onPress={() => void pushNative.openSettings().catch(notifyError)}
          >
            {t('Open phone settings')}
          </Button>
        </View>
      ) : null}
    </View>
  );
}
