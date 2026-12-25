import React from 'react';
import { TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { SnackbarProvider } from '../src/components';
import { ClockScreen } from '../src/clock/ClockScreen';
import { MAIN_STOPWATCH, MAIN_TIMER, readTimer } from '../src/clock/common';
import type { LocalRecord } from '../src/personal/common/records';
import { PhoneStore } from '../src/personal/store';

// Just enough of a phone: records in memory, and what the system allows.
const mockRows = new Map<string, LocalRecord>();
const mockPhone = { state: { notifications: true, channel: true, exact: true, fullScreen: true, volume: 5, hours24: true }, opened: [] as string[], sounds: [] as string[] };
let mockStore: PhoneStore | null = null;
jest.mock('../src/personal/native', () => ({
  toolsNative: {
    clockState: async () => JSON.stringify(mockPhone.state),
    openClockSetting: async (name: string) => void mockPhone.opened.push(name),
    previewSound: async (sound: string) => void mockPhone.sounds.push(sound),
  },
}));
jest.mock('../src/status/device', () => ({ installId: async () => 'this-phone' }));
jest.mock('../src/personal/PersonalProvider', () => {
  const { useEffect, useState } = jest.requireActual('react');
  return {
    usePhoneStore: () => mockStore,
    useRecords: (tool: string, kind: string) => {
      const [rows, setRows] = useState(undefined);
      useEffect(() => {
        const read = () => mockStore!.list(tool as 'clock', kind).then(setRows);
        void read();
        return mockStore!.subscribe(() => void read());
      }, [tool, kind]);
      return rows;
    },
  };
});
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

let app: ReactTestRenderer;
const settle = () => act(async () => { await new Promise<void>(done => { setImmediate(done); }); });
const node = (test: (props: Record<string, any>) => unknown) => {
  const found = app.root.findAll(item => !!test(item.props))[0];
  if (!found) throw new Error('Nothing on the screen matches.');
  return found;
};
const press = async (name: string) => {
  const found = node(props => props.onPress && (props.testID === name || props.accessibilityLabel === name || props.children === name));
  await act(async () => found.props.onPress());
  await settle();
};
const field = (label: string) => app.root.findAll(item => item.type === TextInput && item.props.accessibilityLabel === label)[0];
const type = (label: string, text: string) => act(async () => field(label).props.onChangeText(text));
const shows = (text: string) => JSON.stringify(app.toJSON()).includes(text);
const saved = (kind: string) => [...mockRows.values()].filter(row => row.kind === kind && row.data).map(row => row.data!);
const open = async (tab: string) => {
  await act(async () => { app = TestRenderer.create(<SnackbarProvider><ClockScreen /></SnackbarProvider>); });
  await press(`clock-tab-${tab}`);
};

beforeEach(() => {
  // The running stopwatch asks for every frame; without a pause between them no act() would end.
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(tick => setTimeout(tick, 50, 0) as unknown as number);
  mockRows.clear();
  Object.assign(mockPhone, { opened: [], sounds: [], state: { ...mockPhone.state, notifications: true, exact: true, hours24: true } });
  const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  mockStore = new PhoneStore(
    {
      list: async (tool, kind) => copy([...mockRows.values()].filter(row => row.tool === tool && row.kind === kind && row.data)),
      find: async ids => copy(ids.flatMap(id => mockRows.get(id) ?? [])),
      waiting: async () => ({ rows: [], count: 0, cursor: 0 }),
      write: async rows => { rows.forEach(({ was: _was, ...row }) => mockRows.set(row.id, copy(row))); return true; },
      watch: () => () => {},
    },
    async () => { throw new Error('offline'); },
    () => false,
  );
});
afterEach(async () => {
  await act(async () => app.unmount());
  mockStore?.close();
});

test('an alarm is made without a connection, and keeps 18:30 and "off" when edited in 12 hours', async () => {
  mockPhone.state.hours24 = false;
  await open('alarms');
  await press('alarm-add');
  await type('Hours', '6');
  await type('Minutes', '30');
  await press('PM');
  await type('Name', '<b>Study</b>');
  await press('Repeat: Custom');
  await press('alarm-save');
  expect(shows('Choose at least one day.')).toBe(true);
  expect(saved('alarm')).toEqual([]);
  await press('Monday');
  await press('Sound: Loud');
  expect(mockPhone.sounds).toContain('loud');
  await press('alarm-save');
  expect(saved('alarm')).toMatchObject([{ hour: 18, minute: 30, label: '<b>Study</b>', repeat: 'custom', days: [1], sound: 'loud', on: true }]);
  expect(shows('<b>Study</b>')).toBe(true);

  const id = [...mockRows.values()].find(row => row.kind === 'alarm')!.id;
  await act(async () => node(props => props.testID === `alarm-switch-${id}` && props.onValueChange).props.onValueChange(false));
  await settle();
  await press(`alarm-${id}`);
  await press('alarm-save');
  expect(saved('alarm')).toMatchObject([{ hour: 18, minute: 30, on: false }]);

  await press(`alarm-${id}`);
  await press('Delete');
  expect(saved('alarm')).toEqual([]);
  await press('Undo');
  expect(saved('alarm')).toHaveLength(1);
});

test('a timer belongs to this phone, pauses, and cannot be changed while it runs', async () => {
  await open('timer');
  await press('timer-5');
  await press('timer-start');
  const timer = () => readTimer(mockRows.get(MAIN_TIMER)!.data)!;
  expect(timer()).toMatchObject({ duration: 300_000, device: 'this-phone' });
  expect(timer().endsAt! - Date.now()).toBeGreaterThan(299_000);
  expect(field('Minutes').props.editable).toBe(false);
  await press('timer-10');
  expect(timer().duration).toBe(300_000);
  await press('timer-pause');
  expect(timer().endsAt).toBeNull();
  await press('timer-reset');
  expect(field('Minutes').props.value).toBe('05');
});

test('the stopwatch marks laps and can be brought back after a reset', async () => {
  await open('stopwatch');
  await press('watch-start');
  await press('watch-lap');
  await press('watch-lap');
  await press('watch-stop');
  expect(mockRows.get(MAIN_STOPWATCH)!.data!.laps).toHaveLength(2);
  await press('watch-reset');
  expect(mockRows.get(MAIN_STOPWATCH)!.data!.laps).toHaveLength(0);
  await press('Undo');
  expect(mockRows.get(MAIN_STOPWATCH)!.data!.laps).toHaveLength(2);
});

test('cities can be found, added and removed', async () => {
  await open('world');
  await press('city-add');
  await type('Search cities', 'toky');
  await press('Tokyo');
  expect(saved('city')).toMatchObject([{ name: 'Tokyo', zone: 'Asia/Tokyo' }]);
  await press('Remove Tokyo');
  expect(saved('city')).toEqual([]);
});

test('says what stops alarms from ringing and opens that setting', async () => {
  mockPhone.state.exact = false;
  await open('alarms');
  await press('clock-fix-exact');
  expect(mockPhone.opened).toEqual(['exact']);
});

test('settings are saved where the web reads them, and the face follows', async () => {
  await open('more');
  expect(shows('Alarms can ring on this phone, also when it is locked.')).toBe(true);
  await press('Clock shows: Digital');
  await press('Snooze: 15 min');
  expect(saved('profile')).toMatchObject([{ 'clock.face': 'digital', 'clock.snooze': '15' }]);
  await press('clock-tab-clock');
  expect(shows('RNSVGSvgView')).toBe(true); // Icons only; the round face is gone.
  expect(app.root.findAll(item => item.props.viewBox === '0 0 200 200')).toHaveLength(0);
});
