import { t } from '../i18n';
import { toolsNative } from '../personal/native';

/** The words of the ring screen and its notification, which show without the app. */
export const ringWords = () => ({
  alarm: t('Alarm'),
  timer: t('Timer'),
  timeUp: t('Time is up'),
  snooze: t('Snooze {minutes} min'),
  stop: t('Stop'),
  more: t('{count} more waiting'),
  missed: t('Missed alarm'),
  solve: t('Solve this to stop the alarm'),
  wrong: t('Not quite. Try again.'),
  erase: t('Delete'),
  channel: t('Alarms and timers'),
});

/** What Android allows the alarm clock. */
export type ClockState = {
  notifications: boolean;
  /** The channel of ringing alarms may still pop up. */
  channel: boolean;
  exact: boolean;
  fullScreen: boolean;
  /** The phone's alarm volume. */
  volume: number;
  /** The phone itself shows 24 hours. */
  hours24: boolean;
};
export const clockState = async (): Promise<ClockState | null> =>
  toolsNative ? JSON.parse(await toolsNative.clockState()) : null;

export type ClockProblem = {
  setting: 'notifications' | 'channel' | 'exact' | 'fullScreen' | 'volume';
  /** Without it an alarm may not be noticed at all. */
  serious: boolean;
  title: string;
  text: string;
};
/** What stands between an alarm and the member, most important first, and how to change it. */
export function clockProblems(state: ClockState): ClockProblem[] {
  const problems: (ClockProblem | false)[] = [
    !state.notifications && {
      setting: 'notifications',
      serious: true,
      title: t('Notifications are off'),
      text: t('Alarms still make a sound, but the screen to stop them cannot open by itself. Allow notifications for Famora.'),
    },
    state.notifications && !state.channel && {
      setting: 'channel',
      serious: true,
      title: t('Alarm notifications are turned down'),
      text: t('Set “Alarms and timers” to pop up on the screen, so you can stop an alarm.'),
    },
    !state.exact && {
      setting: 'exact',
      serious: true,
      title: t('Alarms may ring late'),
      text: t('Android may delay them by many minutes. Turn on “Alarms and reminders” for Famora.'),
    },
    state.notifications && !state.fullScreen && {
      setting: 'fullScreen',
      serious: false,
      title: t('Alarms cannot fill the locked screen'),
      text: t('They ring, and show as a notification only. Allow full-screen notifications for Famora.'),
    },
    state.volume === 0 && {
      setting: 'volume',
      serious: true,
      title: t('The alarm volume is at zero'),
      text: t('Alarms only vibrate. Turn up the alarm volume of this phone.'),
    },
  ];
  return problems.filter(problem => problem !== false);
}
export const openClockSetting = (setting: ClockProblem['setting']) =>
  toolsNative?.openClockSetting(setting) ?? Promise.resolve();
