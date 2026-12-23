import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radius, SHEET_WIDTH, space, TARGET, usePalette } from '../theme';
import { AppText } from './AppText';

type Snack = { message: string; action?: { label: string; onPress: () => void } };
type Show = (snack: Snack) => void;

const SnackbarContext = createContext<Show>(() => {});
/** Shows a short confirmation at the bottom. A new one replaces the last. */
export const useSnackbar = () => useContext(SnackbarContext);

/** Clears the tab bar and the FAB, which stay usable meanwhile. */
const LIFT = 144;

/** Sits under open sheets and full-screen forms: close those first. */
export function SnackbarProvider({ children }: { children: React.ReactNode }) {
  const c = usePalette();
  const [snack, setSnack] = useState<Snack | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turn = useRef(0);
  const stop = () => {
    turn.current += 1;
    if (timer.current) clearTimeout(timer.current);
  };
  useEffect(() => stop, []);
  const show = useCallback<Show>(next => {
    stop();
    const mine = turn.current;
    setSnack(next);
    const hideAfter = (ms: number) => {
      if (mine !== turn.current) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setSnack(null), ms);
    };
    const usual = next.action ? 8000 : 4000;
    hideAfter(usual);
    // Android lets people ask for more time to read messages.
    void AccessibilityInfo.getRecommendedTimeoutMillis?.(usual)
      ?.then(ms => {
        if (ms > usual) hideAfter(ms);
      })
      .catch(() => {});
  }, []);
  return (
    <SnackbarContext.Provider value={show}>
      <View style={{ flex: 1 }}>
        {children}
        {snack ? (
          <SafeAreaView
            edges={['bottom', 'left', 'right']}
            pointerEvents="box-none"
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' }}
          >
            <View
              accessibilityLiveRegion="polite"
              style={{
                marginBottom: LIFT,
                marginHorizontal: space.lg,
                maxWidth: SHEET_WIDTH,
                flexDirection: 'row',
                alignItems: 'center',
                minHeight: TARGET,
                paddingLeft: space.lg,
                paddingRight: snack.action ? space.xs : space.lg,
                borderRadius: radius.control,
                backgroundColor: c.text,
              }}
            >
              <AppText
                role="secondary"
                style={{ color: c.background, flexShrink: 1, paddingVertical: space.md }}
              >
                {snack.message}
              </AppText>
              {snack.action ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={snack.action.label}
                  onPress={() => {
                    stop();
                    setSnack(null);
                    snack.action?.onPress();
                  }}
                  style={({ pressed }) => ({
                    minHeight: TARGET,
                    minWidth: TARGET,
                    paddingHorizontal: space.md,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <AppText
                    role="secondary"
                    style={{
                      color: c.background,
                      fontWeight: '600',
                      textDecorationLine: 'underline',
                    }}
                  >
                    {snack.action.label}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          </SafeAreaView>
        ) : null}
      </View>
    </SnackbarContext.Provider>
  );
}
