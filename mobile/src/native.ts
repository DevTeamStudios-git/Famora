import {
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';

export type PickedFile = {
  uri: string;
  name: string;
  type: string;
  size: number;
  durationMs?: number;
};
/** A file from the system's document picker; no address when it is too large. */
export type ChosenFile = { uri: string | null; name: string; size: number; type?: string };
/** What the phone can tell about a file: see conversation/common/files. */
export type DescribedFile = {
  durationMs?: number;
  width?: number;
  height?: number;
  pages?: number;
  excerpt?: string;
  /** A JPEG of a video or of a PDF's first page. */
  posterUri?: string;
};
export type UpdatePhase =
  | 'IDLE'
  | 'CHECKING'
  | 'UPDATE_AVAILABLE'
  | 'DOWNLOADING'
  | 'READY_TO_INSTALL'
  | 'PERMISSION_REQUIRED'
  | 'INSTALLING'
  | 'INSTALLED_NEEDS_RELAUNCH'
  | 'UP_TO_DATE'
  | 'ERROR';

export type AppUpdateState = {
  supported: boolean;
  currentVersion: string;
  currentVersionCode: number;
  autoUpdates: boolean;
  state: UpdatePhase;
  latestVersion: string | null;
  releaseNotes: string | null;
  releaseUrl: string | null;
  lastCheckedAt: number;
  error: string | null;
  progress: number;
  canInstall: boolean;
  pendingRelaunch: boolean;
  pendingRelaunchVersion: string | null;
  /** The user cancelled the installer for latestVersion; only a manual install retries it. */
  installDeclined: boolean;
};

export const unsupportedUpdateState = (): AppUpdateState => ({
  supported: false,
  currentVersion: '',
  currentVersionCode: 0,
  autoUpdates: true,
  state: 'IDLE',
  latestVersion: null,
  releaseNotes: null,
  releaseUrl: null,
  lastCheckedAt: 0,
  error: null,
  progress: 0,
  canInstall: false,
  pendingRelaunch: false,
  pendingRelaunchVersion: null,
  installDeclined: false,
});

type NativeUpdateServices = {
  getUpdateState(): Promise<AppUpdateState>;
  setAutoUpdates(enabled: boolean): Promise<AppUpdateState>;
  saveUpdateTexts(ready: string, install: string): void;
  checkForUpdate(auto: boolean): Promise<AppUpdateState>;
  installUpdate(): Promise<AppUpdateState>;
  clearRelaunchPrompt(): Promise<AppUpdateState>;
  openInstallPermissionSettings(): Promise<boolean>;
  relaunchApp(): Promise<boolean>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};
type NativeServices = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  createPKCE(): Promise<{ verifier: string; challenge: string }>;
  pickFile(): Promise<PickedFile | null>;
  pickFiles(multiple: boolean, maxBytes: number): Promise<ChosenFile[]>;
  describeFile(uri: string, mime: string): Promise<DescribedFile>;
  onMobileData(): Promise<boolean>;
  openFile(url: string, name: string, mime: string, maxBytes: number): Promise<void>;
  readTextFile(url: string, maxBytes: number): Promise<string>;
  copyText(text: string): Promise<void>;
  pickDateTime(initialISO: string): Promise<string | null>;
  pickDate(initialISO: string): Promise<string | null>;
  downloadFile(url: string, name: string, mime: string): Promise<number>;
  startRecording(): Promise<void>;
  stopRecording(): Promise<PickedFile | null>;
  playTones?(tones: readonly object[]): void;
  pushState?(): Promise<PushState>;
  savePush?(user: string | null, sound: boolean, vibrate: boolean, names: Record<string, string>): Promise<void>;
  openNotificationSettings?(): Promise<void>;
};
/** Notifications on this phone while the app is closed. */
export type PushState = {
  /** Whether this build can get them at all. */
  supported: boolean;
  /** Whether Android lets the app show them. */
  allowed: boolean;
  sound: boolean;
  vibrate: boolean;
  /** Who they are for; null while they are off. */
  user: string | null;
};
const bridge: NativeServices & Partial<NativeUpdateServices> =
  NativeModules.FamoraNative;
const requireNative = () => {
  if (!bridge)
    throw new Error(
      'Famora native services are unavailable. Rebuild the Android application.',
    );
  return bridge;
};
const updateBridge = (): NativeUpdateServices | null => {
  if (
    Platform.OS !== 'android' ||
    !bridge ||
    typeof bridge.getUpdateState !== 'function'
  )
    return null;
  return bridge as NativeUpdateServices;
};
export const appUpdates = {
  isSupported: () => !!updateBridge(),
  getState: async (): Promise<AppUpdateState> =>
    updateBridge()?.getUpdateState() ?? unsupportedUpdateState(),
  setAutoUpdates: async (enabled: boolean): Promise<AppUpdateState> => {
    const updates = updateBridge();
    if (!updates) return unsupportedUpdateState();
    return updates.setAutoUpdates(enabled);
  },
  /** The words of the notification shown while the app is closed. */
  saveTexts: (ready: string, install: string): void =>
    updateBridge()?.saveUpdateTexts(ready, install),
  checkForUpdate: async (auto: boolean): Promise<AppUpdateState> => {
    const updates = updateBridge();
    if (!updates) return unsupportedUpdateState();
    return updates.checkForUpdate(auto);
  },
  installUpdate: async (): Promise<AppUpdateState> => {
    const updates = updateBridge();
    if (!updates) return unsupportedUpdateState();
    return updates.installUpdate();
  },
  clearRelaunchPrompt: async (): Promise<AppUpdateState> => {
    const updates = updateBridge();
    if (!updates) return unsupportedUpdateState();
    return updates.clearRelaunchPrompt();
  },
  openInstallPermissionSettings: async (): Promise<void> => {
    const updates = updateBridge();
    if (!updates) return;
    await updates.openInstallPermissionSettings();
  },
  relaunchApp: async (): Promise<void> => {
    const updates = updateBridge();
    if (!updates) return;
    await updates.relaunchApp();
  },
  subscribe: (listener: (state: AppUpdateState) => void): (() => void) => {
    const updates = updateBridge();
    if (!updates) return () => {};
    const emitter = new NativeEventEmitter(
      updates as unknown as ConstructorParameters<
        typeof NativeEventEmitter
      >[0],
    );
    const subscription = emitter.addListener('FamoraUpdateState', next => {
      if (next && typeof next === 'object')
        listener(next as AppUpdateState);
    });
    return () => subscription.remove();
  },
};
export const secureStorage = {
  getItem: (key: string) => requireNative().getItem(key),
  setItem: (key: string, value: string) => requireNative().setItem(key, value),
  removeItem: (key: string) => requireNative().removeItem(key),
};
/** Short tones, at the phone's system sound volume. Nothing without the native part. */
export const playTones = (tones: readonly object[]) => bridge?.playTones?.(tones);
export const pushNative = {
  state: async (): Promise<PushState> =>
    (await bridge?.pushState?.()) ?? { supported: false, allowed: false, sound: true, vibrate: true, user: null },
  save: async (user: string | null, sound: boolean, vibrate: boolean, names: Record<string, string>) => {
    await bridge?.savePush?.(user, sound, vibrate, names);
  },
  openSettings: async () => {
    await bridge?.openNotificationSettings?.();
  },
};
export const createPKCE = () => requireNative().createPKCE();
export const pickFile = () => requireNative().pickFile();
/** Empty when nothing was chosen. */
export const pickFiles = (multiple: boolean, maxBytes: number) =>
  requireNative().pickFiles(multiple, maxBytes);
/** Never rejects: a file the phone can't read is still sent. */
export const describeFile = (uri: string, mime: string): Promise<DescribedFile> =>
  requireNative()
    .describeFile(uri, mime)
    .catch(() => ({}));
export const onMobileData = () =>
  requireNative()
    .onMobileData()
    .catch(() => false);
/** Rejects with the code NO_APP when the phone has nothing to show it with. */
export const openFile = (url: string, name: string, mime: string, maxBytes: number) =>
  requireNative().openFile(url, name, mime, maxBytes);
export const readTextFile = (url: string, maxBytes: number) =>
  requireNative().readTextFile(url, maxBytes);
export const copyText = (text: string) => requireNative().copyText(text);
export const pickDateTime = (initialISO: string, dateOnly = false) =>
  dateOnly
    ? requireNative().pickDate(initialISO)
    : requireNative().pickDateTime(initialISO);
export async function downloadFile(
  url: string,
  name: string,
  mime = 'application/octet-stream',
) {
  if (Platform.OS === 'android' && Number(Platform.Version) < 29) {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
    );
    if (result !== PermissionsAndroid.RESULTS.GRANTED)
      throw new Error('Allow file storage access to save this download.');
  }
  return requireNative().downloadFile(url, name, mime);
}
export const download = downloadFile;
export async function startRecording() {
  if (Platform.OS === 'android') {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );
    if (result !== PermissionsAndroid.RESULTS.GRANTED)
      throw new Error('Allow microphone access to record a voice message.');
  }
  return requireNative().startRecording();
}
export const stopRecording = () => requireNative().stopRecording();
