import { PermissionsAndroid, Platform } from 'react-native';
import { getMessaging, getToken, onTokenRefresh } from '@react-native-firebase/messaging';
import { t } from '../i18n';
import { pushNative, secureStorage, type PushState } from '../native';
import { deviceName, installId } from '../status/device';
import { PUSH_GROUP_LABELS, PUSH_GROUPS } from './common/settings';

// Notifications on this phone while Famora is closed. The phone keeps who they
// are for, so nothing shows after someone signed out, even without a network.

/** Whoever had them on when signing out gets them back when signing in again. */
const AGAIN = 'famora.push.again';

type Action = <T>(action: string, id?: string, value?: string, data?: Record<string, unknown>) => Promise<T>;

const groupNames = () => Object.fromEntries(PUSH_GROUPS.map(group => [group, t(PUSH_GROUP_LABELS[group])]));
export const savePhone = (state: PushState, patch: Partial<Pick<PushState, 'user' | 'sound' | 'vibrate'>>) => {
  const next = { ...state, ...patch };
  return pushNative.save(next.user, next.sound, next.vibrate, groupNames());
};

async function announce(action: Action, renew: boolean, known?: string) {
  const token = known ?? (await getToken(getMessaging()));
  return action<{ on: boolean }>('notification-phone-on', undefined, undefined, {
    install: await installId(),
    name: deviceName(),
    token,
    renew,
  });
}

/** Android 13 and later ask the member; before that the app is simply allowed. */
export async function askPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return (await pushNative.state()).allowed;
  const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  return answer === PermissionsAndroid.RESULTS.GRANTED;
}

export async function turnOn(userId: string, action: Action) {
  await announce(action, false);
  await savePhone(await pushNative.state(), { user: userId });
}

export async function turnOff(action: Action) {
  // The phone first: it then stays dark even if the server can't be reached.
  await savePhone(await pushNative.state(), { user: null });
  await action('notification-phone-off', undefined, await installId());
}

/** On sign-in and at every start: keeps the address fresh, or learns that this phone was removed. */
export async function checkIn(userId: string, action: Action) {
  const state = await pushNative.state();
  if (!state.supported) return;
  const again = (await secureStorage.getItem(AGAIN)) === userId;
  if (state.user !== userId && !again) {
    // Someone else signed in: what is for the one before is not theirs to see.
    if (state.user) await savePhone(state, { user: null });
    return;
  }
  const { on } = await announce(action, !again);
  await savePhone(state, { user: on ? userId : null });
  if (again) await secureStorage.removeItem(AGAIN);
}

/** Firebase changes a phone's address now and then. Returns what stops listening. */
export function followAddress(action: Action) {
  return onTokenRefresh(getMessaging(), token => {
    void announce(action, true, token).catch(() => {}); // The next start tries again.
  });
}

/** Before signing out. Never fails: signing out must always work. */
export async function leavePhone() {
  try {
    const state = await pushNative.state();
    if (!state.user) return;
    await secureStorage.setItem(AGAIN, state.user);
    await savePhone(state, { user: null });
  } catch {
    // Without the native part there is nothing to leave.
  }
}

/** What a tapped notification opens, or null for any other address. */
export function openedNotification(url: string | null): { link: string; id: string } | null {
  if (!url?.startsWith('famora://open?')) return null;
  const query = new URLSearchParams(url.slice(url.indexOf('?') + 1));
  const link = query.get('link') ?? '';
  return link.startsWith('/') ? { link, id: query.get('id') ?? '' } : null;
}
