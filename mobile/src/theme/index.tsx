import React, { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';
import { useClient } from '../client';
import { buildPalette, type Palette } from './palette';

export * from './tokens';
export { buildPalette, type Palette } from './palette';

const ThemeContext = createContext<Palette>(buildPalette());

export function AppTheme({ children }: { children: React.ReactNode }) {
  const { session } = useClient();
  const scheme = useColorScheme();
  const mode = session?.preferences.appearance?.theme;
  const accessibility = session?.preferences.accessibility;
  return (
    <ThemeContext.Provider
      value={buildPalette({
        isDark: mode === 'dark' || (mode !== 'light' && scheme === 'dark'),
        highContrast: accessibility?.highContrast === true,
        largerText: accessibility?.largerText === true,
        reducedMotion: accessibility?.reducedMotion === true,
        compact: session?.preferences.appearance?.density === 'compact',
      })}
    >
      {children}
    </ThemeContext.Provider>
  );
}
export const usePalette = () => useContext(ThemeContext);
