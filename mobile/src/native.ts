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
  pickDateTime(initialISO: string): Promise<string | null>;
  pickDate(initialISO: string): Promise<string | null>;
  downloadFile(url: string, name: string, mime: string): Promise<number>;
  startRecording(): Promise<void>;
  stopRecording(): Promise<PickedFile | null>;
  playTones?(tones: readonly object[]): void;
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
export const createPKCE = () => requireNative().createPKCE();
export const pickFile = () => requireNative().pickFile();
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
