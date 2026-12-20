import 'react-native-url-polyfill/auto';
import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors } from '../src/theme';
import { useSettingsStore } from '../src/store/settingsStore';
import { coordinator } from '../src/services/sessionCoordinator';

export default function RootLayout() {
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  useEffect(() => {
    loadSettings()
      .then(() => {
        try {
          coordinator.connectSignaling();
        } catch (e) {
          console.warn('Signaling init warning:', e);
        }
      })
      .catch((err) => {
        console.warn('Settings load warning:', err);
      });

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        coordinator.syncClipboardOnForeground();
      }
    });
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaProvider style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: colors.backgroundElevated,
          },
          headerTintColor: colors.text,
          headerTitleStyle: {
            fontWeight: 'bold',
          },
          contentStyle: {
            backgroundColor: colors.background,
          },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="session"
          options={{
            headerShown: false,
            orientation: 'landscape',
          }}
        />
        <Stack.Screen
          name="host-session"
          options={{
            headerShown: true,
            title: 'Sharing Screen to PC',
          }}
        />
      </Stack>
    </SafeAreaProvider>
  );
}
