import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { HomeScreen } from '../src/home';
import { setLocale } from '../src/i18n';
import { eventTime, greeting } from '../src/labels';

const mockResources: Record<string, unknown> = {};
const mockPaths: string[] = [];
let mockError = '';
jest.mock('../src/client', () => ({
  useClient: () => ({ session: null }),
  useResource: (path: string | null) => {
    if (path) mockPaths.push(path);
    return {
      loading: false,
      error: path ? mockError : '',
      refresh: jest.fn(async () => {}),
      data: path ? mockResources[path.split('?')[0]] : undefined,
    };
  },
}));
jest.mock('../src/native', () => ({}));

const NOW = new Date(2026, 11, 22, 15);
const iso = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
const event = (id: string, from: string, to: string, more = {}) => ({
  id,
  title: id,
  startAt: from,
  endAt: to,
  allDay: false,
  ...more,
});
const session = { modules: { tasks: {}, announcements: {} } } as never;
let view: ReactTestRenderer;
const navigate = jest.fn();
const open = (allowed = ['agenda.read', 'games.play'], from = session) =>
  act(async () => {
    view = TestRenderer.create(
      <HomeScreen
        session={from}
        permitted={key => allowed.includes(key)}
        navigate={navigate}
      />,
    );
  });
const texts = () =>
  view.root.findAllByType(Text).map(node => [node.props.children].flat(9).join(''));
const headings = () =>
  view.root
    .findAll(node => node.type === Text && node.props.accessibilityRole === 'header')
    .map(node => node.props.children);

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  setLocale('en');
  mockError = '';
  mockPaths.length = 0;
  mockResources.agenda = [];
  mockResources['workspace/tasks'] = { items: [], members: [] };
  mockResources['workspace/announcements'] = { items: [], members: [] };
});
afterEach(async () => {
  await act(async () => view.unmount());
  jest.useRealTimers();
});

test('shows today, what comes next, open tasks and announcements', async () => {
  mockResources.agenda = [
    event('Brunch', iso(26, 11), iso(26, 12)),
    event('Dinner', iso(22, 18), iso(22, 20)),
    event('Dentist', iso(22, 14), iso(22, 15)),
  ];
  mockResources['workspace/tasks'] = {
    members: [{ id: 'mom', name: 'Mom' }],
    items: [
      { id: 'a', title: 'Buy bread', detail: 'TODO · MEDIUM', values: { status: 'TODO', assigneeId: 'mom', dueAt: iso(23, 12) } },
      { id: 'b', title: 'Done already', values: { status: 'COMPLETED' } },
    ],
  };
  mockResources['workspace/announcements'] = {
    items: [{ id: 'n', title: 'Snow day', body: 'No school.', values: {} }],
  };
  await open();
  expect(headings()).toEqual(['Today', 'Coming up', 'Tasks for the family', 'Announcements']);
  const shown = texts();
  expect(shown.indexOf('Dentist')).toBeLessThan(shown.indexOf('Dinner'));
  expect(shown.indexOf('Dinner')).toBeLessThan(shown.indexOf('Brunch'));
  expect(shown).toContain('Wed, Dec 23 · Mom');
  expect(shown).not.toContain('Done already');
  expect(shown.join(' ')).not.toMatch(/TODO|Shortcuts/);
});

test('a quiet day has one message, and a failure is not a quiet day', async () => {
  await open();
  expect(headings()).toEqual([]);
  expect(texts()).toContain('A quiet day');
  await act(async () => view.unmount());
  mockError = 'Could not refresh.';
  await open();
  expect(texts()).toContain('Could not refresh.');
  expect(texts()).not.toContain('A quiet day');
});

test('asks only for what the member may see, and waits with a skeleton', async () => {
  await open([], { modules: {} } as never);
  expect(mockPaths).toEqual([]);
  expect(view.root.findAll(node => node.props.testID === 'home-playroom')).toHaveLength(0);
  await act(async () => view.unmount());
  delete mockResources.agenda;
  await open();
  expect(
    view.root.findAll(node => node.props.accessibilityRole === 'progressbar').length,
  ).toBeGreaterThan(0);
  expect(texts()).not.toContain('A quiet day');
});

test('the greeting and event times follow the clock and the language', async () => {
  await open();
  expect(greeting('Alex', new Date(2026, 11, 22, 8))).toBe('Good morning, Alex');
  expect(greeting('Alex', NOW)).toBe('Good afternoon, Alex');
  setLocale('de');
  expect(greeting('Alex', new Date(2026, 11, 22, 23))).toBe('Guten Abend, Alex');
  const trip = event('Trip', iso(21, 9), iso(23, 17));
  expect(eventTime(trip, '2026-12-21')).toBe('9:00');
  expect(eventTime(trip, '2026-12-22')).toBe('Den ganzen Tag');
  expect(eventTime(trip, '2026-12-23')).toBe('Bis 17:00');
});
