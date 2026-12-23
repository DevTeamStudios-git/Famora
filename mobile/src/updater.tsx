import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  AppState,
  PermissionsAndroid,
  Platform,
  View,
} from 'react-native';
import { appUpdates, type AppUpdateState } from './native';
import { t, useLocale } from './i18n';
import { Button, Card, Label, Toggle, styles, usePalette } from './ui';

const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const emptyUpdateState = (): AppUpdateState => ({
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

/** A downloaded update installs by itself unless the user cancelled that version. */
const shouldAutoInstall = (
  state: Pick<AppUpdateState, 'state' | 'installDeclined'>,
) =>
  state.state === 'READY_TO_INSTALL' && !state.installDeclined;

type UpdatesContextValue = {
  state: AppUpdateState;
  supported: boolean;
  busy: boolean;
  setAutoUpdates: (enabled: boolean) => Promise<void>;
  downloadAndInstall: () => Promise<void>;
  relaunch: () => void;
  dismissRelaunch: () => void;
  refresh: () => Promise<void>;
};

const UpdateContext = createContext<UpdatesContextValue | null>(null);

export function useUpdates(): UpdatesContextValue {
  const value = useContext(UpdateContext);
  if (!value)
    throw new Error('useUpdates must be used inside UpdateProvider.');
  return value;
}

export function updateStatusLabel(state: AppUpdateState): string {
  switch (state.state) {
    case 'CHECKING':
      return t('Checking for updates…');
    case 'UPDATE_AVAILABLE':
      return t('Update {version} is available.', {
        version: state.latestVersion || '',
      });
    case 'DOWNLOADING':
      return t('Downloading update… {percent}%', {
        percent: Math.max(0, Math.min(100, state.progress)),
      });
    case 'READY_TO_INSTALL':
      return t('Update downloaded and ready to install.');
    case 'PERMISSION_REQUIRED':
      return t('Allow app installs to finish updating.');
    case 'INSTALLING':
      return t('Installing update…');
    case 'INSTALLED_NEEDS_RELAUNCH':
      return t('Update installed. Relaunch the app to use the new version.');
    case 'UP_TO_DATE':
      return t('Famora is up to date.');
    case 'ERROR':
      return state.error || t('Could not check for updates. Try again later.');
    default:
      return t('Updates are checked automatically.');
  }
}

export function UpdateProvider({ children }: { children: React.ReactNode }) {
  useLocale();
  const updates = appUpdates as typeof appUpdates | undefined;
  const supported =
    !!updates &&
    typeof updates.isSupported === 'function' &&
    updates.isSupported();
  const [state, setState] = useState<AppUpdateState>(emptyUpdateState);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const permissionPromptedRef = useRef<string | null>(null);
  const relaunchPromptedRef = useRef<string | null>(null);
  const resumeInstallRef = useRef(false);

  const applyState = useCallback((next: AppUpdateState) => {
    setState(next);
  }, []);

  const setBusyState = useCallback((value: boolean) => {
    busyRef.current = value;
    setBusy(value);
  }, []);

  const relaunch = useCallback(() => {
    relaunchPromptedRef.current = null;
    if (!updates) return;
    // Clear the prompt first, or it would come back after every relaunch.
    void updates
      .clearRelaunchPrompt()
      .catch(() => {})
      .then(() => updates.relaunchApp())
      .catch(() => {});
  }, [updates]);

  const dismissRelaunch = useCallback(() => {
    if (!updates) return;
    void updates
      .clearRelaunchPrompt()
      .then(next => {
        relaunchPromptedRef.current = null;
        applyState(next);
      })
      .catch(() => {
        relaunchPromptedRef.current = null;
      });
  }, [applyState, updates]);

  const showPermissionAlert = useCallback(
    (version: string | null, force = false) => {
      const key = version || 'update';
      if (!force && permissionPromptedRef.current === key) return;
      permissionPromptedRef.current = key;
      Alert.alert(
        t('Allow app installs'),
        t(
          'Android needs your permission to install updates from Famora. Open settings, allow installs from this app, then come back to finish.',
        ),
        [
          {
            text: t('Later'),
            style: 'cancel',
            onPress: () => {
              resumeInstallRef.current = false;
            },
          },
          {
            text: t('Open settings'),
            onPress: () => {
              resumeInstallRef.current = true;
              if (!updates) return;
              void updates.openInstallPermissionSettings().catch(() => {
                resumeInstallRef.current = false;
              });
            },
          },
        ],
        { cancelable: false },
      );
    },
    [updates],
  );

  const installInternal = useCallback(
    async (manual: boolean) => {
      if (!supported || !updates || busyRef.current) return null;
      setBusyState(true);
      try {
        const next = await updates.installUpdate();
        applyState(next);
        if (next.state === 'PERMISSION_REQUIRED')
          showPermissionAlert(next.latestVersion, manual);
        if (next.state === 'ERROR' && manual) {
          Alert.alert(
            t('Update failed'),
            next.error || t('Could not start the update. Try again later.'),
          );
        }
        return next;
      } catch (problem) {
        if (manual) {
          Alert.alert(
            t('Update failed'),
            problem instanceof Error
              ? problem.message
              : t('Could not start the update. Try again later.'),
          );
        }
        return null;
      } finally {
        setBusyState(false);
      }
    },
    [applyState, setBusyState, showPermissionAlert, supported, updates],
  );

  const checkInternal = useCallback(
    async (auto: boolean, manual: boolean) => {
      if (!supported || !updates || busyRef.current) return null;
      setBusyState(true);
      try {
        const next = await updates.checkForUpdate(auto);
        applyState(next);
        if (next.state === 'ERROR' && manual) {
          Alert.alert(
            t('Update failed'),
            next.error || t('Could not check for updates. Try again later.'),
          );
        }
        if (next.state === 'UP_TO_DATE' && manual) {
          Alert.alert(t('No updates'), t('Famora is up to date.'));
        }
        if (next.state === 'PERMISSION_REQUIRED')
          showPermissionAlert(next.latestVersion, manual);
        return next;
      } catch (problem) {
        if (manual) {
          Alert.alert(
            t('Update failed'),
            problem instanceof Error
              ? problem.message
              : t('Could not check for updates. Try again later.'),
          );
        }
        return null;
      } finally {
        setBusyState(false);
      }
    },
    [applyState, setBusyState, showPermissionAlert, supported, updates],
  );

  const refresh = useCallback(async () => {
    if (!supported || !updates) return;
    try {
      applyState(await updates.getState());
    } catch {
    }
  }, [applyState, supported, updates]);

  const refreshAndResume = useCallback(async () => {
    if (!supported || !updates) return;
    try {
      const next = await updates.getState();
      applyState(next);
      if (next.pendingRelaunch) return;
      if (resumeInstallRef.current) {
        if (
          next.canInstall &&
          ['PERMISSION_REQUIRED', 'READY_TO_INSTALL', 'UPDATE_AVAILABLE'].includes(
            next.state,
          )
        ) {
          resumeInstallRef.current = false;
          permissionPromptedRef.current = null;
          void installInternal(false);
          return;
        }
        if (!next.canInstall) resumeInstallRef.current = false;
      }
      if (!next.autoUpdates) return;
      if (shouldAutoInstall(next)) {
        void installInternal(false);
        return;
      }
      if (next.state === 'PERMISSION_REQUIRED' && !next.canInstall) {
        showPermissionAlert(next.latestVersion, false);
        return;
      }
      const stale =
        !next.lastCheckedAt ||
        Date.now() - next.lastCheckedAt >= AUTO_CHECK_INTERVAL_MS;
      if (
        stale &&
        !['CHECKING', 'DOWNLOADING', 'INSTALLING'].includes(next.state)
      ) {
        void checkInternal(true, false);
      }
    } catch {
    }
  }, [
    applyState,
    checkInternal,
    installInternal,
    showPermissionAlert,
    supported,
    updates,
  ]);

  const downloadAndInstall = useCallback(async () => {
    await checkInternal(false, true);
  }, [checkInternal]);

  const setAutoUpdates = useCallback(
    async (enabled: boolean) => {
      if (!supported || !updates) return;
      if (
        enabled &&
        Platform.OS === 'android' &&
        Number(Platform.Version) >= 33
      ) {
        try {
          await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          );
        } catch {
        }
      }
      try {
        const next = await updates.setAutoUpdates(enabled);
        applyState(next);
        permissionPromptedRef.current = null;
        resumeInstallRef.current = false;
        if (!enabled) return;
        if (next.pendingRelaunch) return;
        if (shouldAutoInstall(next)) {
          if (next.canInstall) void installInternal(false);
          else showPermissionAlert(next.latestVersion, false);
          return;
        }
        if (next.state === 'PERMISSION_REQUIRED' && !next.canInstall) {
          showPermissionAlert(next.latestVersion, false);
          return;
        }
        const stale =
          !next.lastCheckedAt ||
          Date.now() - next.lastCheckedAt >= AUTO_CHECK_INTERVAL_MS;
        if (
          stale &&
          !['CHECKING', 'DOWNLOADING', 'INSTALLING'].includes(next.state)
        ) {
          void checkInternal(true, false);
        }
      } catch (problem) {
        Alert.alert(
          t('Update failed'),
          problem instanceof Error
            ? problem.message
            : t('Could not start the update. Try again later.'),
        );
      }
    },
    [
      applyState,
      checkInternal,
      installInternal,
      showPermissionAlert,
      supported,
      updates,
    ],
  );

  useEffect(() => {
    if (!supported || !updates) return;
    let cancelled = false;
    const unsubscribe = updates.subscribe(next => {
      if (!cancelled) applyState(next);
    });
    const load = async () => {
      try {
        const next = await updates.getState();
        if (cancelled) return;
        applyState(next);
        if (next.pendingRelaunch) return;
        if (!next.autoUpdates) return;
        if (shouldAutoInstall(next)) {
          void installInternal(false);
          return;
        }
        if (next.state === 'PERMISSION_REQUIRED' && !next.canInstall) {
          showPermissionAlert(next.latestVersion, false);
          return;
        }
        const stale =
          !next.lastCheckedAt ||
          Date.now() - next.lastCheckedAt >= AUTO_CHECK_INTERVAL_MS;
        if (
          stale &&
          !['CHECKING', 'DOWNLOADING', 'INSTALLING'].includes(next.state)
        ) {
          void checkInternal(true, false);
        }
      } catch {
      }
    };
    void load();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [
    applyState,
    checkInternal,
    installInternal,
    showPermissionAlert,
    supported,
    updates,
  ]);

  useEffect(() => {
    if (!supported || !updates) return;
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') void refreshAndResume();
    });
    return () => subscription.remove();
  }, [refreshAndResume, supported, updates]);

  useEffect(() => {
    if (!state.pendingRelaunch) return;
    const key = state.pendingRelaunchVersion || 'update';
    if (relaunchPromptedRef.current === key) return;
    relaunchPromptedRef.current = key;
    Alert.alert(
      t('Update installed'),
      t('Update installed. Relaunch the app to use the new version.'),
      [
        {
          text: t('Later'),
          style: 'cancel',
          onPress: dismissRelaunch,
        },
        {
          text: t('Relaunch'),
          onPress: relaunch,
        },
      ],
      { cancelable: false },
    );
  }, [
    dismissRelaunch,
    relaunch,
    state.pendingRelaunch,
    state.pendingRelaunchVersion,
  ]);

  useEffect(() => {
    if (!supported || state.pendingRelaunch || !state.autoUpdates) return;
    if (
      shouldAutoInstall({
        state: state.state,
        installDeclined: state.installDeclined,
      }) &&
      !busyRef.current
    ) {
      void installInternal(false);
      return;
    }
    if (state.state === 'PERMISSION_REQUIRED' && !state.canInstall) {
      showPermissionAlert(state.latestVersion, false);
    }
  }, [
    installInternal,
    showPermissionAlert,
    state.autoUpdates,
    state.canInstall,
    state.installDeclined,
    state.latestVersion,
    state.pendingRelaunch,
    state.state,
    supported,
  ]);

  const value = useMemo<UpdatesContextValue>(
    () => ({
      state,
      supported,
      busy,
      setAutoUpdates,
      downloadAndInstall,
      relaunch,
      dismissRelaunch,
      refresh,
    }),
    [
      busy,
      dismissRelaunch,
      downloadAndInstall,
      refresh,
      relaunch,
      setAutoUpdates,
      state,
      supported,
    ],
  );

  return (
    <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
  );
}

export function UpdateSettingsCard() {
  useLocale();
  const {
    state,
    supported,
    busy,
    setAutoUpdates,
    downloadAndInstall,
    relaunch,
    dismissRelaunch,
  } = useUpdates();
  const c = usePalette();
  const working =
    busy || ['CHECKING', 'DOWNLOADING', 'INSTALLING'].includes(state.state);
  return (
    <Card>
      <Label style={styles.sectionTitle}>{t('App updates')}</Label>
      {supported ? (
        <>
          <Label muted>
            {t('Version {version} (build {build})', {
              version: state.currentVersion || '—',
              build: state.currentVersionCode || '—',
            })}
          </Label>
          <Toggle
            label={t('Install app updates automatically')}
            value={state.autoUpdates}
            onChange={value => {
              void setAutoUpdates(value);
            }}
          />
          <Label muted>
            {t(
              'When automatic updates are on, Famora checks GitHub Releases, downloads a newer version and opens the installer. You can still install updates manually at any time.',
            )}
          </Label>
          <Label muted>{updateStatusLabel(state)}</Label>
          {state.state === 'DOWNLOADING' ? (
            <View
              style={{
                height: 6,
                borderRadius: 3,
                backgroundColor: c.line,
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  width: `${Math.max(0, Math.min(100, state.progress))}%`,
                  height: 6,
                  backgroundColor: c.primary,
                }}
              />
            </View>
          ) : null}
          {state.pendingRelaunch ? (
            <>
              <Button onPress={relaunch}>{t('Relaunch now')}</Button>
              <Button quiet onPress={dismissRelaunch}>
                {t('Later')}
              </Button>
            </>
          ) : null}
          <Button
            secondary
            disabled={working}
            onPress={() => {
              void downloadAndInstall();
            }}
            testID="manual-update-button"
          >
            {t('Download and Install app update(s)')}
          </Button>
        </>
      ) : (
        <Label muted>{t('App updates are available in the Android app.')}</Label>
      )}
    </Card>
  );
}
