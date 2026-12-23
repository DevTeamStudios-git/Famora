import React from 'react';
import { Alert, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { AdminScreen } from '../src/admin';
import { setLocale } from '../src/i18n';
import { pickFile } from '../src/native';
import { MembersScreen, SearchScreen } from '../src/resources';
import { SettingsScreen } from '../src/settings';
import type { Field } from '../src/types';
import { FormModal } from '../src/ui';

const sections = {
  appearance: {
    title: 'Appearance',
    fields: [{ name: 'theme', label: 'Theme', options: ['system', 'light', 'dark'] }],
    defaults: { theme: 'system' },
  },
  playroom: {
    title: 'Playroom',
    fields: [
      { name: 'timer', label: 'Timer', options: ['Standard', '20 seconds'] },
      { name: 'sound', label: 'Sound', type: 'checkbox' },
      { name: 'animations', label: 'Animations', type: 'checkbox' },
    ],
    defaults: { timer: 'Standard', sound: true, animations: true },
  },
};
const mockSession = {
  user: { id: 'u', displayName: 'Alex', email: 'alex@example.com' },
  family: { id: 'f', name: 'Example family' },
  role: 'FAMILY_CHIEF',
  permissions: ['chat.read', 'agenda.read', 'agenda.view', 'new.thing'],
  preferences: { playroom: { sound: false } } as Record<string, object>,
  preferenceSections: sections,
};
const mockApi = jest.fn();
const mockRefreshSession = jest.fn(async () => {});
const mockResources: Record<string, unknown> = {};
jest.mock('../src/client', () => ({
  useClient: () => ({
    api: mockApi,
    session: mockSession,
    refreshSession: mockRefreshSession,
    server: 'https://famora.example',
  }),
  useAction: () => jest.fn(),
  useResource: (key: string | null) => ({
    data: key ? mockResources[key] : undefined,
    loading: false,
    error: '',
    refresh: jest.fn(async () => {}),
  }),
}));
jest.mock('../src/native', () => ({ pickFile: jest.fn(), pickDateTime: jest.fn() }));
jest.mock('../src/updater', () => ({
  UpdateSettings: () => null,
  useUpdates: () => ({ state: { currentVersion: '1.2' } }),
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

let view: ReactTestRenderer.ReactTestRenderer;
const render = (element: React.ReactElement) =>
  act(async () => {
    view = ReactTestRenderer.create(element);
  });
const texts = () =>
  view.root.findAllByType(Text).map(node => [node.props.children].flat(9).join(''));
const byId = (testID: string) =>
  view.root.findAll(node => node.props.testID === testID && node.props.onPress)[0];
const press = (testID: string) => act(async () => byId(testID).props.onPress());
const type = (testID: string, value: string) =>
  act(async () =>
    view.root
      .findAll(node => node.props.testID === testID && node.props.onChangeText)[0]
      .props.onChangeText(value),
  );
const sent = (call: unknown[]) =>
  Object.fromEntries(
    (call[1] as { body: { entries(): Iterable<[string, unknown]> } }).body.entries(),
  );
const navigate = jest.fn();

beforeEach(() => {
  setLocale('en');
  jest.clearAllMocks();
  mockApi.mockReset();
  mockSession.preferences = { playroom: { sound: false } };
  for (const key of Object.keys(mockResources)) delete mockResources[key];
});
afterEach(async () => {
  jest.useRealTimers();
  await act(async () => view?.unmount());
});

// --- Forms ------------------------------------------------------------------

const fields: Field[] = [
  { name: 'title', label: 'Title', required: true },
  { name: 'servings', label: 'Servings', type: 'number' },
  { name: 'file', label: 'File', type: 'file' },
];
const form = (props: Partial<React.ComponentProps<typeof FormModal>> = {}) => (
  <FormModal title="New" fields={fields} onClose={() => {}} onSave={async () => {}} {...props} />
);

test('each mistake is named under its field and goes away once it is corrected', async () => {
  const onSave = jest.fn(async () => {});
  await render(form({ onSave, values: { servings: 'four' } }));
  await press('form-save');
  expect(texts()).toEqual(expect.arrayContaining(['This field is required.', 'Enter a number.']));
  expect(onSave).not.toHaveBeenCalled();
  await type('field-title', 'Soup');
  expect(texts()).not.toContain('This field is required.');
  expect(texts()).toContain('Enter a number.');
  await type('field-servings', '4');
  await press('form-save');
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Soup', servings: '4' }),
    {},
  );
});

test('closing asks only when something would be lost', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const onClose = jest.fn();
  await render(form({ onClose, values: { title: 'Soup' } }));
  await type('field-title', 'Stew');
  await press('form-close');
  expect(onClose).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalledTimes(1);
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  expect(onClose).toHaveBeenCalledTimes(1);
  await type('field-title', 'Soup');
  await press('form-close');
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(alert).toHaveBeenCalledTimes(1);
  alert.mockRestore();
});

test('a chosen file counts as a change, and so does a draft that failed to save', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const onClose = jest.fn();
  jest.mocked(pickFile).mockResolvedValue({ uri: 'content://a', name: 'a.png', type: 'image/png', size: 10 });
  await render(form({ onClose }));
  await press('field-file');
  await press('form-close');
  await act(async () => view.unmount());
  await render(form({ onClose, unsaved: true }));
  await press('form-close');
  expect(alert).toHaveBeenCalledTimes(2);
  expect(onClose).not.toHaveBeenCalled();
  alert.mockRestore();
});

test('an upload field states the size the app can really send', async () => {
  await render(
    form({ fields: [{ name: 'file', label: 'Photo or video (up to 10 MB)', type: 'file' }] }),
  );
  expect(texts()).toContain('Photo or video');
  expect(texts()).toContain('Up to 4 MB.');
  expect(texts().join(' ')).not.toContain('10 MB');
});

// --- Settings ---------------------------------------------------------------

test('a switch sends its whole section back, from what is stored by then', async () => {
  const fresh = {
    ...mockSession,
    preferences: { playroom: { sound: false, timer: '20 seconds' } },
  };
  mockApi.mockResolvedValueOnce(fresh).mockResolvedValueOnce({ success: 'Saved.' });
  await render(<SettingsScreen section="playroom" navigate={navigate} />);
  await press('preference-animations');
  expect(mockApi.mock.calls.map(call => call[0])).toEqual(['session', 'preferences/playroom']);
  // The timer was changed on another device; an empty value means off.
  expect(sent(mockApi.mock.calls[1])).toEqual({
    timer: '20 seconds',
    sound: '',
    animations: '',
  });
  expect(mockRefreshSession).toHaveBeenCalled();
});

test('two quick changes are both kept', async () => {
  let saved: object = { sound: false };
  mockApi.mockImplementation(async (key: string, options?: { body: unknown }) => {
    if (key === 'session') return { ...mockSession, preferences: { playroom: saved } };
    const body = sent([key, options]);
    saved = { timer: body.timer, sound: body.sound === 'on', animations: body.animations === 'on' };
    return {};
  });
  await render(<SettingsScreen section="playroom" navigate={navigate} />);
  await act(async () => {
    byId('preference-sound').props.onPress();
    byId('preference-animations').props.onPress();
  });
  expect(saved).toEqual({ timer: 'Standard', sound: true, animations: false });
});

test('a switch that could not be saved goes back', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockApi.mockRejectedValue(new Error('Offline'));
  await render(<SettingsScreen section="playroom" navigate={navigate} />);
  await press('preference-sound');
  expect(alert).toHaveBeenCalled();
  expect(byId('preference-sound').props.accessibilityState.checked).toBe(false);
  alert.mockRestore();
});

test('settings open sections and name permissions in words', async () => {
  await render(<SettingsScreen navigate={navigate} />);
  expect(texts()).toContain('Family Chief');
  await press('settings-playroom');
  expect(navigate).toHaveBeenCalledWith({ name: 'settings', section: 'playroom' });
  await press('settings-permissions');
  expect(texts()).toContain('Read family chat');
  expect(texts()).not.toContain('chat.read');
  // Two permissions with the same words are listed once.
  expect(texts().filter(text => text === 'View the family agenda')).toHaveLength(1);
});

// --- Search, members, admin -------------------------------------------------

test('results are grouped by kind, and a new kind is not lost', async () => {
  mockResources['search?q=soup&shared=1'] = [
    { id: '1', title: 'Lentil soup', type: 'Recipe', path: '/tools/recipes' },
    { id: '2', title: 'Buy soup', type: 'Task', path: '/tasks' },
    { id: '4', title: 'Soup page', type: 'Shared', path: '/shared/4' },
    { id: '3', title: 'Soup night', type: 'Album', path: '/tools/memories' },
  ];
  await render(<SearchScreen query=" soup " navigate={navigate} />);
  expect(texts()).toEqual(['Tasks', 'Buy soup', 'Recipes', 'Lentil soup', 'Shared', 'Soup page', 'Album', 'Soup night']);
  await press('found-4');
  expect(navigate).toHaveBeenCalledWith({ name: 'shared-post', id: '4' });
  await press('found-2');
  expect(navigate).toHaveBeenCalledWith({ name: 'workspace', kind: 'tasks' });
});

test('members and invitations are separate and can be searched', async () => {
  mockResources.members = [
    { id: '1', displayRole: 'CO_FAMILY_CHIEF', user: { displayName: 'Mom' } },
    { id: '2', displayRole: 'MEMBER', invited: true, user: { displayName: 'Sam' } },
  ];
  await render(<MembersScreen />);
  expect(texts()).toEqual(
    expect.arrayContaining([
      'Members',
      'Mom',
      'Co-Family Chief',
      'Invited, not signed in yet',
      'Sam',
    ]),
  );
  await type('member-search', 'mo');
  expect(texts()).not.toContain('Sam');
});

const person = (id: string, title: string, body: string) => ({ id, title, body });
const manage = (id: string, action: string, title: string) => ({
  title,
  action,
  fields: [{ name: 'role', label: 'Role', options: ['MEMBER', 'CO_FAMILY_CHIEF'] }],
  values: { id, role: 'MEMBER' },
});
test('a member row opens what can be changed about that member', async () => {
  mockResources['admin/roles'] = {
    title: 'Roles & permissions',
    links: [],
    items: [
      person('a', 'Mom', 'Family Chief · ACTIVE\n'),
      person('b', 'Sam', 'Member · DISABLED\nchat.send: denied · tasks.assign: allowed'),
    ],
    forms: [manage('b', 'role', 'Role: Sam'), manage('b', 'grant', 'Permission override: Sam')],
  };
  await render(<AdminScreen section="roles" navigate={navigate} onTitle={() => {}} />);
  expect(texts()).toContain('Family Chief · Active');
  expect(texts()).toContain('Member · Disabled · Permissions changed: 2');
  expect(byId('admin-item-a')).toBeUndefined();
  await press('admin-item-b');
  expect(texts()).toContain('Send messages: Never allow');
  await press('admin-role');
  expect(view.root.findByType(FormModal).props.values).toEqual({ id: 'b', role: 'MEMBER' });
  mockApi.mockResolvedValue({ success: 'Saved.' });
  await press('form-save');
  expect(mockApi.mock.calls[0][0]).toBe('admin/role');
  expect(sent(mockApi.mock.calls[0])).toEqual({ id: 'b', role: 'MEMBER' });
});

test('tools and the audit log read as words', async () => {
  mockResources['admin/tools'] = {
    title: 'Tools management',
    links: [],
    items: [],
    forms: ['dms', 'games', 'tasks', 'files', 'polls', 'chat'].map(key => ({
      title: key,
      action: 'feature',
      fields: [{ name: 'enabled', label: `Enable ${key}`, type: 'checkbox' }],
      values: { key, enabled: key !== 'dms' },
    })),
  };
  await render(<AdminScreen section="tools" navigate={navigate} onTitle={() => {}} />);
  expect(texts().slice(0, 4)).toEqual(['Direct messages', 'Off', 'Playroom', 'On']);
  await type('admin-search', 'playroom');
  expect(texts()).toEqual(['Playroom', 'On']);
  await act(async () => view.unmount());

  mockResources['admin/audit-log'] = {
    title: 'Audit log',
    links: [],
    forms: [],
    items: [person('1', 'admin.role', 'SUCCESS · Mom · 2026-12-22T10:00:00.000Z')],
  };
  await render(<AdminScreen section="audit-log" navigate={navigate} onTitle={() => {}} />);
  expect(texts()[0]).toBe('Changed a role');
  expect(texts()[1]).toMatch(/^Done · Mom · Dec 22, 2026/);
});
