import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ClientProvider } from './src/client';
import { SnackbarProvider } from './src/components';
import { NotificationProvider } from './src/notifications/NotificationProvider';
import { StatusProvider } from './src/status/StatusProvider';
import { PersonalProvider } from './src/personal/PersonalProvider';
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
              <StatusProvider>
                <NotificationProvider>
                  <PersonalProvider>
                    <Famora />
                  </PersonalProvider>
                </NotificationProvider>
              </StatusProvider>
            </UpdateProvider>
          </SnackbarProvider>
        </AppTheme>
      </ClientProvider>
    </SafeAreaProvider>
  );
}
