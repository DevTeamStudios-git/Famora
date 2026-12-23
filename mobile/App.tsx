import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ClientProvider } from './src/client';
import { SnackbarProvider } from './src/components';
import { AppTheme } from './src/theme';
import { UpdateProvider } from './src/updater';
import Famora from './src/Famora';

export default function App() {
  return (
    <SafeAreaProvider>
      <ClientProvider>
        <AppTheme>
          <SnackbarProvider>
            <UpdateProvider>
              <Famora />
            </UpdateProvider>
          </SnackbarProvider>
        </AppTheme>
      </ClientProvider>
    </SafeAreaProvider>
  );
}
