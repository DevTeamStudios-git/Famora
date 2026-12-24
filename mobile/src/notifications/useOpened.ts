import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { secureStorage } from '../native';
import { openedNotification } from './phone';

const LAST = 'famora.push.opened';

/**
 * The notification someone tapped, until it is done. Android gives an app that
 * is opened again from the recent ones its old address back, so the last one
 * is remembered and not opened twice.
 */
export function useOpened() {
  const [opened, setOpened] = useState<{ link: string; id: string } | null>(null);
  useEffect(() => {
    let over = false;
    const take = async (url?: string | null) => {
      const found = openedNotification(url ?? null);
      if (!found || !url) return;
      if ((await secureStorage.getItem(LAST).catch(() => null)) === url) return;
      await secureStorage.setItem(LAST, url).catch(() => {});
      if (!over) setOpened(found);
    };
    const links = Linking.addEventListener('url', ({ url }) => void take(url));
    void Linking.getInitialURL().then(take).catch(() => {});
    return () => {
      over = true;
      links.remove();
    };
  }, []);
  const done = useCallback(() => setOpened(null), []);
  return { opened, done };
}
