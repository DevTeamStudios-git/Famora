import { Platform } from 'react-native';
import { secureStorage } from '../native';

const KEY = 'famora.install';
let known: Promise<string> | undefined;

/** Names this installation, so the server can tell a member's devices apart. */
export function installId() {
  known ??= (async () => {
    const saved = await secureStorage.getItem(KEY);
    if (saved) return saved;
    // Only has to be unique, not secret: the server ties it to the account.
    const id = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
      Math.floor(Math.random() * 16).toString(16),
    );
    await secureStorage.setItem(KEY, id);
    return id;
  })();
  known.catch(() => (known = undefined));
  return known;
}

/** "Google Pixel 7", for the list of devices. */
export function deviceName() {
  const { Brand, Model } = Platform.constants as { Brand?: string; Model?: string };
  const name = [Brand && Brand[0].toUpperCase() + Brand.slice(1), Model].filter(Boolean).join(' ');
  return name.slice(0, 60) || undefined;
}
