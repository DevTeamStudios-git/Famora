import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Alert, AppState, Text } from 'react-native';

import type { AppUpdateState } from '../src/native';

const baseState = (): AppUpdateState => ({
  supported: true,
  currentVersion: '1.2',
  currentVersionCode: 3,
  autoUpdates: true,
  state: 'IDLE',
  latestVersion: null,
  releaseNotes: null,
  releaseUrl: null,
  lastCheckedAt: Date.now(),
  error: null,
  progress: 0,
  canInstall: true,
  pendingRelaunch: false,
  pendingRelaunchVersion: null,
  installDeclined: false,
});

let mockState: AppUpdateState = baseState();
const mockUpdateApi = {
  isSupported: jest.fn(() => true),
  getState: jest.fn(async () => mockState),
  setAutoUpdates: jest.fn(async (enabled: boolean) => {
    mockState = { ...mockState, autoUpdates: enabled };
    return mockState;
  }),
  saveTexts: jest.fn(),
  checkForUpdate: jest.fn(async (_auto: boolean) => mockState),
  installUpdate: jest.fn(async () => mockState),
  clearRelaunchPrompt: jest.fn(async () => {
    mockState = {
      ...mockState,
      pendingRelaunch: false,
      pendingRelaunchVersion: null,
      state: 'IDLE',
    };
    return mockState;
  }),
  openInstallPermissionSettings: jest.fn(async () => {}),
  relaunchApp: jest.fn(async () => {}),
  subscribe: jest.fn((_listener: (state: AppUpdateState) => void) => jest.fn()),
};

jest.mock('../src/native', () => ({
  get appUpdates() {
    return mockUpdateApi;
  },
  pickFile: jest.fn(),
  pickDateTime: jest.fn(),
}));

import {
  UpdateProvider,
  UpdateSettings,
  updateStatusLabel,
  useUpdates,
} from '../src/updater';

let current!: ReturnType<typeof useUpdates>;
function Probe() {
  current = useUpdates();
  return null;
}

type View = ReactTestRenderer.ReactTestRenderer;
const mounted: View[] = [];
const flush = async () => {
  await ReactTestRenderer.act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  });
};
const mount = async (withCard = false) => {
  let view!: View;
  await ReactTestRenderer.act(async () => {
    view = ReactTestRenderer.create(
      <UpdateProvider>
        <Probe />
        {withCard ? <UpdateSettings /> : null}
      </UpdateProvider>,
    );
  });
  mounted.push(view);
  await flush();
  await flush();
  return view;
};
const texts = (view: View) =>
  view.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''));

beforeEach(() => {
  mockState = baseState();
  jest.clearAllMocks();
  mockUpdateApi.isSupported.mockReturnValue(true);
  mockUpdateApi.getState.mockImplementation(async () => mockState);
  mockUpdateApi.setAutoUpdates.mockImplementation(async (enabled: boolean) => {
    mockState = { ...mockState, autoUpdates: enabled };
    return mockState;
  });
  mockUpdateApi.checkForUpdate.mockImplementation(async () => mockState);
  mockUpdateApi.installUpdate.mockImplementation(async () => mockState);
  mockUpdateApi.clearRelaunchPrompt.mockImplementation(async () => {
    mockState = {
      ...mockState,
      pendingRelaunch: false,
      pendingRelaunchVersion: null,
      state: 'IDLE',
    };
    return mockState;
  });
  mockUpdateApi.openInstallPermissionSettings.mockResolvedValue(undefined);
  mockUpdateApi.relaunchApp.mockResolvedValue(undefined);
  mockUpdateApi.subscribe.mockImplementation(
    (_listener: (state: AppUpdateState) => void) => jest.fn(),
  );
});

afterEach(async () => {
  while (mounted.length) {
    const view = mounted.pop()!;
    await ReactTestRenderer.act(async () => view.unmount());
  }
  jest.restoreAllMocks();
});

test('automatic updates check on launch when the last check is stale', async () => {
  mockState = {
    ...baseState(),
    lastCheckedAt: 0,
    state: 'IDLE',
  };
  mockUpdateApi.checkForUpdate.mockResolvedValue({
    ...mockState,
    state: 'UP_TO_DATE',
    lastCheckedAt: Date.now(),
  });
  await mount();
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledWith(true);
});

test('disabling automatic updates stops automatic checks but manual install still works', async () => {
  mockState = {
    ...baseState(),
    autoUpdates: false,
    lastCheckedAt: 0,
  };
  mockUpdateApi.checkForUpdate.mockResolvedValue({
    ...mockState,
    state: 'UP_TO_DATE',
    lastCheckedAt: Date.now(),
  });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const view = await mount(true);
  expect(mockUpdateApi.checkForUpdate).not.toHaveBeenCalled();
  expect(texts(view)).toContain('Download and Install app update(s)');

  const button = view.root.findByProps({ testID: 'manual-update-button' });
  await ReactTestRenderer.act(async () => {
    button.props.onPress();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  });
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledWith(false);
  expect(alert).toHaveBeenCalledWith(
    'No updates',
    'Famora is up to date.',
  );
});

test('the settings toggle saves the automatic update preference', async () => {
  const view = await mount(true);
  const toggle = view.root
    .findAllByProps({ testID: 'auto-updates' })
    .find(node => node.props.accessibilityRole === 'switch');
  expect(toggle!.props.accessibilityLabel).toBe('Install app updates automatically');
  await ReactTestRenderer.act(async () => {
    toggle!.props.onPress();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  });
  expect(mockUpdateApi.setAutoUpdates).toHaveBeenCalledWith(false);
});

test('a missing install permission opens Android settings and resumes installing on return', async () => {
  mockState = {
    ...baseState(),
    state: 'PERMISSION_REQUIRED',
    latestVersion: '1.3',
    canInstall: false,
  };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const appState = jest.spyOn(AppState, 'addEventListener');
  await mount();
  expect(alert).toHaveBeenCalled();
  const permissionCall = alert.mock.calls.find(call => call[0] === 'Allow app installs');
  expect(permissionCall).toBeDefined();
  const buttons = permissionCall![2] as { text: string; onPress?: () => void }[];
  const openSettings = buttons.find(button => button.text === 'Open settings');
  await ReactTestRenderer.act(async () => {
    openSettings!.onPress!();
  });
  expect(mockUpdateApi.openInstallPermissionSettings).toHaveBeenCalled();

  mockState = { ...mockState, canInstall: true };
  mockUpdateApi.installUpdate.mockResolvedValue({
    ...mockState,
    state: 'INSTALLING',
  });
  const changeHandler = appState.mock.calls.find(call => call[0] === 'change')?.[1] as (
    state: string,
  ) => void;
  await ReactTestRenderer.act(async () => {
    changeHandler('active');
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  });
  await flush();
  expect(mockUpdateApi.installUpdate).toHaveBeenCalled();
});

test('after installation the app asks to relaunch', async () => {
  mockState = {
    ...baseState(),
    state: 'INSTALLED_NEEDS_RELAUNCH',
    pendingRelaunch: true,
    pendingRelaunchVersion: '1.3',
  };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await mount();
  const installedCall = alert.mock.calls.find(call => call[0] === 'Update installed');
  expect(installedCall).toBeDefined();
  const buttons = installedCall![2] as { text: string; onPress?: () => void }[];
  const relaunch = buttons.find(button => button.text === 'Relaunch');
  expect(relaunch).toBeDefined();
  await ReactTestRenderer.act(async () => {
    relaunch!.onPress!();
  });
  await flush();
  expect(mockUpdateApi.clearRelaunchPrompt).toHaveBeenCalled();
  expect(mockUpdateApi.relaunchApp).toHaveBeenCalled();
  expect(mockState.pendingRelaunch).toBe(false);
});

const returnToApp = async (appState: jest.SpyInstance) => {
  const handler = appState.mock.calls
    .filter(call => call[0] === 'change')
    .pop()![1] as (state: string) => void;
  await ReactTestRenderer.act(async () => handler('active'));
  await flush();
};

test('cancelling the installer does not open it again until the user asks', async () => {
  mockState = { ...baseState(), state: 'READY_TO_INSTALL', latestVersion: '1.3' };
  mockUpdateApi.installUpdate.mockImplementation(async () => {
    mockState = { ...mockState, state: 'INSTALLING' };
    return mockState;
  });
  const appState = jest.spyOn(AppState, 'addEventListener');
  const view = await mount(true);
  expect(mockUpdateApi.installUpdate).toHaveBeenCalledTimes(1);

  mockState = { ...mockState, state: 'READY_TO_INSTALL', installDeclined: true };
  for (let i = 0; i < 3; i++) await returnToApp(appState);
  expect(mockUpdateApi.installUpdate).toHaveBeenCalledTimes(1);

  const button = view.root.findByProps({ testID: 'manual-update-button' });
  expect(button.props.disabled).toBe(false);
  await ReactTestRenderer.act(async () => button.props.onPress());
  await flush();
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledWith(false);
});

test('choosing Later for the install permission is not asked again on every return', async () => {
  mockState = {
    ...baseState(),
    state: 'PERMISSION_REQUIRED',
    latestVersion: '1.3',
    canInstall: false,
  };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const appState = jest.spyOn(AppState, 'addEventListener');
  await mount();
  expect(alert).toHaveBeenCalledTimes(1);
  const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  await ReactTestRenderer.act(async () =>
    buttons.find(button => button.text === 'Later')!.onPress!(),
  );
  for (let i = 0; i < 3; i++) await returnToApp(appState);
  expect(alert).toHaveBeenCalledTimes(1);
});

const HOUR = 60 * 60 * 1000;

test('opening the app looks for updates even when one was looked for an hour ago', async () => {
  mockState = { ...baseState(), state: 'UP_TO_DATE', lastCheckedAt: Date.now() - HOUR };
  await mount();
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledTimes(1);
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledWith(true);
});

test('coming back to the app looks for updates after a while, not every time', async () => {
  mockState = { ...baseState(), state: 'UP_TO_DATE' };
  const appState = jest.spyOn(AppState, 'addEventListener');
  await mount();
  for (let i = 0; i < 3; i++) await returnToApp(appState);
  expect(mockUpdateApi.checkForUpdate).not.toHaveBeenCalled();

  mockState = { ...mockState, lastCheckedAt: Date.now() - 20 * 60 * 1000 };
  await returnToApp(appState);
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledTimes(1);
});

test('a failed check is tried again, but not at every return', async () => {
  mockState = { ...baseState(), state: 'ERROR', error: 'Offline', lastCheckedAt: 0 };
  const appState = jest.spyOn(AppState, 'addEventListener');
  await mount();
  for (let i = 0; i < 3; i++) await returnToApp(appState);
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledTimes(1);

  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + 2 * 60 * 1000);
  await returnToApp(appState);
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledTimes(2);
});

test('a phone clock that was set back does not stop the checks', async () => {
  mockState = { ...baseState(), state: 'UP_TO_DATE', lastCheckedAt: Date.now() + 48 * HOUR };
  await mount();
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledTimes(1);
});

test('an installer left without an answer does not stop later checks', async () => {
  mockState = { ...baseState(), state: 'INSTALLING' };
  const appState = jest.spyOn(AppState, 'addEventListener');
  await mount();
  await returnToApp(appState);
  expect(mockUpdateApi.checkForUpdate).not.toHaveBeenCalled();
  mockState = { ...mockState, lastCheckedAt: Date.now() - HOUR };
  await returnToApp(appState);
  expect(mockUpdateApi.checkForUpdate).toHaveBeenCalledTimes(1);
});

test('an update prepared while the app is away installs on return', async () => {
  const appState = jest.spyOn(AppState, 'addEventListener');
  await mount();
  const listener = mockUpdateApi.subscribe.mock.calls[0][0];
  const before = AppState.currentState;
  try {
    AppState.currentState = 'background';
    mockState = { ...mockState, state: 'READY_TO_INSTALL', latestVersion: '1.3' };
    await ReactTestRenderer.act(async () => listener(mockState));
    await flush();
    expect(mockUpdateApi.installUpdate).not.toHaveBeenCalled();
    AppState.currentState = 'active';
    await returnToApp(appState);
    expect(mockUpdateApi.installUpdate).toHaveBeenCalledTimes(1);
  } finally {
    AppState.currentState = before;
  }
});

test('a downloaded update has an install button, and the notification gets its words', async () => {
  mockState = { ...baseState(), state: 'READY_TO_INSTALL', installDeclined: true };
  const view = await mount(true);
  expect(texts(view)).toContain('Install App Update(s)');
  expect(mockUpdateApi.saveTexts).toHaveBeenCalledWith(
    'Update downloaded and ready to install.',
    'Install App Update(s)',
  );
});

test('an install permission given later lets the waiting update install', async () => {
  mockState = {
    ...baseState(),
    state: 'PERMISSION_REQUIRED',
    latestVersion: '1.3',
    canInstall: true,
  };
  mockUpdateApi.installUpdate.mockImplementation(async () => {
    mockState = { ...mockState, state: 'INSTALLING' };
    return mockState;
  });
  await mount();
  expect(mockUpdateApi.installUpdate).toHaveBeenCalledTimes(1);
});

test('download progress and error states have readable status text', () => {
  expect(
    updateStatusLabel({
      ...baseState(),
      state: 'DOWNLOADING',
      progress: 42,
    }),
  ).toBe('Downloading update… 42%');
  expect(
    updateStatusLabel({
      ...baseState(),
      state: 'ERROR',
      error: 'Offline',
    }),
  ).toBe('Offline');
  expect(current).toBeDefined();
});
