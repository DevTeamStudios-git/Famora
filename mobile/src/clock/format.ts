import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { t, useLocale } from '../i18n';
import { useToolSettings } from '../personal/settings';
import { SUITE_SETTINGS } from '../personal/common/settings';
import { to12, until, wallAt } from './common';
import { clockState, type ClockState } from './native';

/** What the phone allows, asked again whenever the app comes back to the front. */
export function useClockState() {
  const [state, setState] = useState<ClockState | null>(null);
  useEffect(() => {
    let current = true;
    const ask = () => {
      if (AppState.currentState === 'background') return;
      clockState().then(
        next => current && setState(next),
        () => {},
      );
    };
    ask();
    const app = AppState.addEventListener('change', ask);
    return () => {
      current = false;
      app.remove();
    };
  }, []);
  return state;
}

const two = (value: number) => String(value).padStart(2, '0');

/** Times the way this member writes them: as chosen for all tools, or else as the phone does. */
export function useClockFormat(phone: ClockState | null) {
  const locale = useLocale();
  const { values } = useToolSettings(SUITE_SETTINGS);
  const twelve = values.timeFormat === 'auto' ? phone?.hours24 === false : values.timeFormat === '12h';
  return useMemo(() => {
    const wallParts = (hour: number, minute: number, second?: number) => {
      const tail = `:${two(minute)}${second === undefined ? '' : `:${two(second)}`}`;
      if (!twelve) return { digits: two(hour) + tail, half: '' };
      const { hour: shown, pm } = to12(hour);
      return { digits: shown + tail, half: pm ? 'PM' : 'AM' };
    };
    const wallTime = (hour: number, minute: number) => {
      const { digits, half } = wallParts(hour, minute);
      return half ? `${digits} ${half}` : digits;
    };
    const dayName = (day: number, weekday: 'long' | 'short') =>
      new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' }).format(Date.UTC(2026, 0, 4 + day)); // a Sunday
    // As on the web: English weeks start on Sunday.
    const first = locale === 'en' || locale === 'pt' ? 0 : 1;
    return {
      twelve,
      wallParts,
      wallTime,
      dayName,
      time: (at: number, zone: string) => {
        const wall = wallAt(at, zone);
        return wallTime(wall.hour, wall.minute);
      },
      date: (at: number, zone: string) =>
        new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: zone }).format(at),
      week: Array.from({ length: 7 }, (_, index) => (first + index) % 7),
    };
  }, [locale, twelve]);
}
export type ClockFormat = ReturnType<typeof useClockFormat>;

/** "7 h 20 min" */
export function leftText(ms: number) {
  const { days, hours, minutes } = until(ms);
  if (days) return t('{days} d {hours} h', { days, hours });
  return hours ? t('{hours} h {minutes} min', { hours, minutes }) : t('{minutes} min', { minutes });
}

/** The time, renewed at every whole `every` milliseconds while the app shows. */
export function useNow(every = 1000, on = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      setNow(Date.now());
      timer = setTimeout(tick, every - (Date.now() % every));
    };
    tick();
    const app = AppState.addEventListener('change', state => state === 'active' && tick());
    return () => {
      clearTimeout(timer);
      app.remove();
    };
  }, [every, on]);
  return now;
}
