import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors } from '../src/theme';
import { useSettingsStore } from '../src/store/settingsStore';
import { coordinator } from '../src/services/sessionCoordinator';

export default function RootLayout() {
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  useEffect(() => {
    loadSettings().then(() => {
      coordinator.connectSignaling();
    });
  }, []);

  return (
    <>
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
    </>
  );
}
