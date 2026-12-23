import React from 'react';
import { Alert, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { AgendaScreen, EventScreen } from '../src/agenda';
import { EventEditor } from '../src/EventEditor';
import { setLocale } from '../src/i18n';
import { pickDateTime } from '../src/native';

const mockAction = jest.fn();
const mockSession = { memberId: 'me', permissions: [] as string[], features: [] };
const mockData: Record<string, unknown> = {};
jest.mock('../src/client', () => ({
  useClient: () => ({ session: mockSession }),
  useAction: () => mockAction,
  useResource: (path: string) => ({
    loading: false,
    error: '',
    refresh: jest.fn(async () => {}),
    data: mockData[path.split(/[?/]/)[0]],
  }),
}));
jest.mock('../src/native', () => ({ pickDateTime: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

const at = (day: number, hour = 0) => new Date(2026, 11, day, hour).toISOString();
const event = (id: string, start: string, end: string, more = {}) =>
  ({
    id,
    title: id,
    startAt: start,
    endAt: end,
    allDay: false,
    visibility: 'FAMILY',
    createdByMemberId: 'me',
    attendees: [],
    version: 3,
    ...more,
  } as never);

let view: ReactTestRenderer.ReactTestRenderer;
const render = (element: React.ReactElement) =>
  act(async () => {
    view = ReactTestRenderer.create(element);
  });
const texts = () =>
  view.root.findAllByType(Text).map(node => [node.props.children].flat(9).join(''));
const find = (match: (props: Record<string, any>) => boolean) =>
  view.root.findAll(node => Boolean(node.props.onPress) && match(node.props))[0];
const press = (match: string) =>
  act(async () => {
    await find(p => p.testID === match || p.accessibilityLabel === match).props.onPress();
  });
const days = () => [
  ...new Set(
    view.root
      .findAll(node => String(node.props.testID).startsWith('day-'))
      .map(node => node.props.testID),
  ),
];
const type = (testID: string, value: string) =>
  act(async () => {
    view.root
      .findAll(node => node.props.testID === testID && node.props.onChangeText)[0]
      .props.onChangeText(value);
  });

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 15, 12) });
  setLocale('en');
  mockAction.mockReset().mockResolvedValue({});
  mockSession.permissions = [];
  for (const key of Object.keys(mockData)) delete mockData[key];
  mockData.agenda = [];
});
afterEach(async () => {
  await act(async () => view.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('the grid folds to the week of the selected day, and arrows then step weeks', async () => {
  await render(<AgendaScreen navigate={() => {}} />);
  expect(days()).toHaveLength(42);
  await press('agenda-collapse');
  expect(days()).toHaveLength(7);
  expect(days()[0]).toBe('day-2026-12-14');
  await press('Next week');
  await press('Next week');
  await press('Next week');
  expect(days()[0]).toBe('day-2027-01-04');
  expect(texts()).toContain('January 2027');
  await press('agenda-today');
  expect(find(p => p.testID === 'day-2026-12-15').props.accessibilityState.selected).toBe(true);
});

test('the list puts coming events under their day, long ones once', async () => {
  mockData.agenda = [
    event('Over', at(14, 9), at(14, 10)),
    event('Trip', at(13), at(18), { allDay: true }),
    event('Dinner', at(17, 18), at(17, 20)),
  ];
  await render(<AgendaScreen route={{ name: 'agenda', section: 'list' }} navigate={() => {}} />);
  const shown = texts();
  expect(shown).not.toContain('Over');
  expect(shown.filter(text => text === 'Trip')).toHaveLength(1);
  expect(shown.indexOf('Trip')).toBeLessThan(shown.indexOf('Dinner'));
  expect(shown.some(text => text.includes('Until Dec 17'))).toBe(true);
});

test('opening an event remembers the day, and only those allowed can add one', async () => {
  mockData.agenda = [event('Dinner', at(17, 18), at(17, 20))];
  const replace = jest.fn();
  const navigate = jest.fn();
  await render(<AgendaScreen navigate={navigate} replace={replace} />);
  expect(find(p => p.testID === 'new-event')).toBeUndefined();
  await press('day-2026-12-17');
  await act(async () => find(p => /Dinner/.test(p.accessibilityLabel ?? '')).props.onPress());
  expect(replace).toHaveBeenCalledWith({ name: 'agenda', id: '2026-12-17', section: 'month' });
  expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ name: 'event', id: 'Dinner' }));
});

const edit = (existing: never | null, done = jest.fn(), close = jest.fn()) =>
  render(<EventEditor event={existing} date="2026-12-17" onClose={close} onSaved={done} />);

test('a title is asked for under its field, and nothing is sent without it', async () => {
  await edit(null);
  await press('form-save');
  expect(texts()).toContain('Title is required.');
  expect(mockAction).not.toHaveBeenCalled();
});

test('moving the start keeps the length', async () => {
  const done = jest.fn();
  await edit(event('Dinner', at(17, 18), at(17, 20)), done);
  jest.mocked(pickDateTime).mockResolvedValueOnce(at(18, 9));
  await press('event-start');
  await press('form-save');
  expect(mockAction).toHaveBeenCalledWith(
    'event-update',
    'Dinner',
    undefined,
    expect.objectContaining({ startAt: at(18, 9), endAt: at(18, 11), version: 3 }),
  );
  expect(done).toHaveBeenCalled();
});

test('an all-day event shows its last day and is saved back unchanged', async () => {
  await edit(
    event('Trip', at(17), at(20), {
      allDay: true,
      reminders: [{ minutesBefore: 60 }, { minutesBefore: 45 }],
    }),
  );
  expect(texts().some(text => /Dec 19/.test(text))).toBe(true);
  await press('form-save');
  expect(mockAction.mock.calls[0][3]).toMatchObject({
    startAt: at(17),
    endAt: at(20),
    reminders: [{ minutesBefore: 60 }, { minutesBefore: 45 }],
  });
});

test('an end before the start is refused, and a failed save keeps the form open', async () => {
  const done = jest.fn();
  await edit(event('Dinner', at(17, 18), at(17, 20)), done);
  jest.mocked(pickDateTime).mockResolvedValueOnce(at(17, 9));
  await press('event-end');
  await press('form-save');
  expect(texts()).toContain('Choose an end time after the start time.');
  jest.mocked(pickDateTime).mockResolvedValueOnce(at(17, 19));
  await press('event-end');
  mockAction.mockRejectedValueOnce(new Error('Offline'));
  await press('form-save');
  expect(texts()).toContain('Offline');
  expect(done).not.toHaveBeenCalled();
});

test('closing asks first only when something changed', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const close = jest.fn();
  await edit(null, jest.fn(), close);
  await press('Close');
  expect(close).toHaveBeenCalledTimes(1);
  await type('field-title', 'Lunch');
  await press('Close');
  expect(close).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalled();
});

test('a failed response goes back, and actions follow the permissions', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const mine = { memberId: 'me', rsvp: 'YES', member: { displayName: 'Me' } };
  const item = event('Dinner', at(17, 18), at(17, 20), {
    attendees: [mine],
    createdByMemberId: 'ana',
  });
  mockSession.permissions = ['agenda.event.update.own'];
  await render(<EventScreen event={item} navigate={() => {}} back={() => {}} />);
  const chosen = () =>
    find(p => /going/i.test(p.accessibilityLabel ?? '') && p.accessibilityState?.selected)?.props
      .accessibilityLabel;
  expect(chosen()).toBe('Going');
  mockAction.mockRejectedValueOnce(new Error('Offline'));
  await act(async () =>
    find(p => p.accessibilityLabel === 'Not going' || p.accessibilityLabel === "Can't go").props.onPress(),
  );
  expect(chosen()).toBe('Going');
  // Only their creator may change it with this permission.
  expect(texts()).not.toContain('Edit event');
  expect(texts()).not.toContain('Delete event');
});

