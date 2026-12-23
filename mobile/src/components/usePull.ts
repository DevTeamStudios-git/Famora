import { useCallback, useEffect, useRef, useState } from 'react';

/** Pull to refresh that only spins for a pull, not for background updates. */
export function usePull(refresh?: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const onRefresh = useCallback(() => {
    if (!refresh) return;
    setRefreshing(true);
    void refresh().finally(() => {
      if (alive.current) setRefreshing(false);
    });
  }, [refresh]);
  return { refreshing, onRefresh };
}
