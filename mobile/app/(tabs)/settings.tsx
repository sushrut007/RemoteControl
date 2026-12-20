import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  Alert,
  Linking,
  Switch,
} from 'react-native';
import { colors, spacing, typography, borderRadius } from '../../src/theme';
import { Card, PrimaryButton, AppHeader } from '../../src/components';
import { useSettingsStore, DEFAULT_SIGNALING_URL } from '../../src/store/settingsStore';
import { coordinator } from '../../src/services/sessionCoordinator';
import { DarpanNative } from '../../src/services/native/DarpanNative';

export default function SettingsTab() {
  const settings = useSettingsStore();

  const [deviceName, setDeviceName] = useState(settings.deviceName);
  const [signalingUrl, setSignalingUrl] = useState(settings.signalingUrl);
  const [stunUrl, setStunUrl] = useState(settings.stunUrl);

  const handleSave = () => {
    settings.setDeviceName(deviceName.trim());
    settings.setSignalingUrl(signalingUrl.trim());
    settings.setStunUrl(stunUrl.trim());
    coordinator.connectSignaling();
    Alert.alert('Settings Saved', 'Reconnecting to signaling server...');
  };

  const handlePreset = (url: string) => {
    setSignalingUrl(url);
  };

  return (
    <View style={styles.container}>
      <AppHeader title="Settings" subtitle="Connection & permissions" />

      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Device Identification</Text>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Display Name</Text>
            <TextInput
              style={styles.input}
              value={deviceName}
              onChangeText={setDeviceName}
              placeholder="e.g. Android Phone"
              placeholderTextColor={colors.textMuted}
            />
          </View>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Signaling Server</Text>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>WebSocket URL</Text>
            <TextInput
              style={styles.input}
              value={signalingUrl}
              onChangeText={setSignalingUrl}
              placeholder="wss://..."
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <Text style={styles.presetLabel}>Presets</Text>
          <View style={styles.presetRow}>
            <PrimaryButton
              title="Emulator"
              variant="outline"
              style={styles.presetBtn}
              onPress={() => handlePreset('ws://10.0.2.2:8765')}
            />
            <PrimaryButton
              title="Localhost"
              variant="outline"
              style={styles.presetBtn}
              onPress={() => handlePreset('ws://127.0.0.1:8765')}
            />
            <PrimaryButton
              title="Cloud"
              variant="outline"
              style={styles.presetBtn}
              onPress={() => handlePreset(DEFAULT_SIGNALING_URL)}
            />
          </View>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>WebRTC ICE</Text>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>STUN Server URL</Text>
            <TextInput
              style={styles.input}
              value={stunUrl}
              onChangeText={setStunUrl}
              placeholder="stun:stun.l.google.com:19302"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
            />
          </View>
        </Card>

        <Card style={styles.card}>
          <View style={styles.switchRow}>
            <View style={styles.switchText}>
              <Text style={styles.accessTitle}>Clipboard Sync</Text>
              <Text style={styles.accessDesc}>
                Automatically sync copied text and images between connected devices without affecting file transfer history.
              </Text>
            </View>
            <Switch
              value={settings.clipboardSyncEnabled}
              onValueChange={(val) => {
                settings.setClipboardSyncEnabled(val);
                coordinator.getClipboardManager().setEnabled(val);
              }}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.text}
            />
          </View>
        </Card>

        <Card variant="elevated" style={styles.accessCard}>
          <Text style={styles.accessTitle}>Android Accessibility Setup</Text>
          <Text style={styles.accessDesc}>
            Required only when Desktop controls this Android device:
          </Text>
          <View style={styles.stepsList}>
            <Text style={styles.stepItem}>1. If Android blocks Accessibility ("App was denied access"): open App Info, tap the top-right menu, and choose Allow restricted settings.</Text>
            <Text style={styles.stepItem}>2. Open Accessibility Settings and enable Darpan Remote Control Service.</Text>
            <Text style={styles.stepItem}>3. Host a room and grant control when Desktop connects.</Text>
          </View>
          {DarpanNative.isAvailable && (
            <View style={styles.accessActions}>
              <PrimaryButton
                title="1. App Info"
                variant="outline"
                style={styles.flexBtn}
                onPress={() => Linking.openSettings()}
              />
              <PrimaryButton
                title="2. Accessibility"
                variant="primary"
                style={styles.flexBtn}
                onPress={() => DarpanNative.openAccessibilitySettings()}
              />
            </View>
          )}
        </Card>

        <View style={styles.actionRow}>
          <PrimaryButton
            title="Save & Reconnect"
            variant="primary"
            style={styles.flexBtn}
            onPress={handleSave}
          />
          <PrimaryButton
            title="Reset Defaults"
            variant="outline"
            style={styles.flexBtn}
            onPress={async () => {
              await settings.resetDefaults();
              const fresh = useSettingsStore.getState();
              setDeviceName(fresh.deviceName);
              setSignalingUrl(fresh.signalingUrl);
              setStunUrl(fresh.stunUrl);
              coordinator.connectSignaling();
              Alert.alert('Reset', 'Settings restored to defaults.');
            }}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  card: {
    gap: spacing.md,
  },
  sectionTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  inputGroup: {
    gap: spacing.xs,
  },
  inputLabel: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  input: {
    height: 46,
    backgroundColor: colors.backgroundInput,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: typography.fontSizes.md,
  },
  presetLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.textMuted,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  presetBtn: {
    height: 34,
    paddingHorizontal: spacing.md,
  },
  accessCard: {
    gap: spacing.sm,
    borderColor: colors.borderLight,
  },
  accessTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  accessDesc: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  stepsList: {
    gap: 6,
    marginTop: 4,
  },
  stepItem: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    lineHeight: 18,
  },
  accessActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  switchText: {
    flex: 1,
    gap: 4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.xxl,
  },
  flexBtn: {
    flex: 1,
  },
});
