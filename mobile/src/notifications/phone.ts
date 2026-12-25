import { useSyncExternalStore } from 'react';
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
const savePhone = (state: PushState, patch: Partial<Pick<PushState, 'user' | 'sound' | 'vibrate'>>) => {
  const next = { ...state, ...patch };
  return pushNative.save(next.user, next.sound, next.vibrate, groupNames());
};

/**
 * What the settings show. Kept outside of the screen: turning on can take a
 * while, and goes on when someone leaves the settings and comes back.
 */
type Phone = {
  /** Null until first asked. */
  state: PushState | null;
  /** What was chosen, until it is done. */
  wish: { userId: string; on: boolean } | null;
};
let phone: Phone = { state: null, wish: null };
const watchers = new Set<() => void>();
const show = (next: Partial<Phone>) => {
  phone = { ...phone, ...next };
  watchers.forEach(tell => tell());
};
export const usePhone = () =>
  useSyncExternalStore(
    tell => {
      watchers.add(tell);
      return () => watchers.delete(tell);
    },
    () => phone,
  );
export const lookAtPhone = async () => show({ state: await pushNative.state() });

// One change at a time: the check at the start never undoes a choice made meanwhile.
let line: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const result = line.then(work);
  line = result.catch(() => {});
  return result;
}
/** Counts sign-outs, so nothing that was still under way turns this phone on again. */
let signOuts = 0;

const TRIES = 3;
const pause = (ms: number) => new Promise<void>(done => setTimeout(() => done(), ms));
/** Google's service on the phone is sometimes busy, or never answers at all. */
function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error('No answer in time')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function announce(action: Action, renew: boolean, known?: string) {
  const token = known ?? (await inTime(getToken(getMessaging()), 15000));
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

async function turnOn(userId: string, action: Action) {
  const before = signOuts;
  for (let attempt = 1; ; attempt++)
    try {
      await announce(action, false);
      break;
    } catch {
      if (before !== signOuts) return;
      if (attempt === TRIES)
        throw new Error(t('Could not turn on notifications. Check your connection and try again.'));
      await pause(attempt * 1000);
    }
  if (before === signOuts) await savePhone(await pushNative.state(), { user: userId });
}

/** Shows the choice at once, then carries it out. Of several quick ones the last counts. */
export function choosePhone(userId: string, on: boolean, action: Action): Promise<void> {
  const wish = { userId, on };
  show({ wish });
  return inTurn(async () => {
    if (phone.wish !== wish) return;
    try {
      await (on ? turnOn(userId, action) : turnOff(action));
    } finally {
      const state = await pushNative.state();
      show(phone.wish === wish ? { state, wish: null } : { state });
    }
  });
}

export const changeAlerts = (patch: Partial<Pick<PushState, 'sound' | 'vibrate'>>) =>
  inTurn(async () => {
    await savePhone(await pushNative.state(), patch);
    await lookAtPhone();
  });

async function turnOff(action: Action) {
  // The phone first: it then stays dark even if the server can't be reached.
  await savePhone(await pushNative.state(), { user: null });
  await action('notification-phone-off', undefined, await installId());
}

/** On sign-in and at every start: keeps the address fresh, or learns that this phone was removed. */
export const checkIn = (userId: string, action: Action) =>
  inTurn(() => check(userId, action).finally(lookAtPhone));

async function check(userId: string, action: Action) {
  const before = signOuts;
  const state = await pushNative.state();
  if (!state.supported) return;
  const again = (await secureStorage.getItem(AGAIN)) === userId;
  if (state.user !== userId && !again) {
    // Someone else signed in: what is for the one before is not theirs to see.
    if (state.user) await savePhone(state, { user: null });
    return;
  }
  const { on } = await announce(action, !again);
  if (before !== signOuts) return;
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
  signOuts++;
  show({ wish: null });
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
