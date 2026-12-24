import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { useAction, useClient } from '../client';
import { AppText, Button, ListGroup, ListRow, SectionHeader, SwitchRow } from '../components';
import { t } from '../i18n';
import { pushNative, type PushState } from '../native';
import { installId } from '../status/device';
import { space } from '../theme';
import { notifyError } from '../ui';
import { askPermission, savePhone, turnOff, turnOn } from './phone';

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
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [tested, setTested] = useState(false);
  const look = useCallback(async () => setState(await pushNative.state()), []);
  useEffect(() => {
    void look();
    // Back from Android's settings, the permission may be another.
    const app = AppState.addEventListener('change', next => {
      if (next === 'active') void look();
    });
    return () => app.remove();
  }, [look]);
  if (!state?.supported || !userId) return null;

  const on = state.user === userId;
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work()
      .catch(notifyError)
      .then(look)
      .finally(() => setBusy(false));
  };
  const toggle = (next: boolean) =>
    run(async () => {
      if (!next) await turnOff(action);
      else {
        if (!state.allowed) {
          if (!(await explain())) return;
          // Still turned on when refused: it works as soon as Android allows it.
          await askPermission();
        }
        await turnOn(userId, action);
      }
      await onChange();
    });
  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title={t('This phone')} />
      <ListGroup>
        <SwitchRow
          testID="phone-push"
          title={t('Notify me while Famora is closed')}
          value={on}
          disabled={busy}
          onChange={toggle}
        />
        {on && state.allowed ? (
          <SwitchRow
            testID="phone-sound"
            title={t('Sound')}
            value={state.sound}
            disabled={busy}
            onChange={sound => run(() => savePhone(state, { sound }))}
          />
        ) : null}
        {on && state.allowed ? (
          <SwitchRow
            testID="phone-vibrate"
            title={t('Vibration')}
            value={state.vibrate}
            disabled={busy}
            onChange={vibrate => run(() => savePhone(state, { vibrate }))}
          />
        ) : null}
        {on && state.allowed ? (
          <ListRow
            testID="phone-test"
            title={t('Send a test notification')}
            detail={tested ? t('Sent. It should appear within a few seconds.') : undefined}
            disabled={busy}
            onPress={() =>
              run(async () => {
                setTested(false);
                await action('notification-test', undefined, await installId());
                setTested(true);
              })
            }
          />
        ) : null}
        {on && state.allowed ? (
          <ListRow
            testID="phone-settings"
            title={t('More options in Android settings')}
            onPress={() => void pushNative.openSettings().catch(notifyError)}
          />
        ) : null}
      </ListGroup>
      {on && !state.allowed ? (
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
