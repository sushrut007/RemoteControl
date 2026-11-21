import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  Alert,
} from 'react-native';
import { colors, spacing, typography, borderRadius } from '../../src/theme';
import { Card, PrimaryButton, AppHeader } from '../../src/components';
import { useSettingsStore } from '../../src/store/settingsStore';
import { coordinator } from '../../src/services/sessionCoordinator';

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
      <AppHeader title="Settings" subtitle="Connection & Accessibility configuration" />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Device Info */}
        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Device Identification</Text>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Device Display Name</Text>
            <TextInput
              style={styles.input}
              value={deviceName}
              onChangeText={setDeviceName}
              placeholder="e.g. Sushrut Phone"
              placeholderTextColor={colors.textMuted}
            />
          </View>
        </Card>

        {/* Signaling Configuration */}
        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Signaling Server</Text>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>WebSocket Server URL</Text>
            <TextInput
              style={styles.input}
              value={signalingUrl}
              onChangeText={setSignalingUrl}
              placeholder="ws://10.0.2.2:8765 or wss://..."
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          {/* Quick presets */}
          <Text style={styles.presetLabel}>Quick Presets:</Text>
          <View style={styles.presetRow}>
            <PrimaryButton
              title="Emulator (10.0.2.2)"
              variant="outline"
              style={styles.presetBtn}
              onPress={() => handlePreset('ws://10.0.2.2:8765')}
            />
            <PrimaryButton
              title="Localhost (127.0.0.1)"
              variant="outline"
              style={styles.presetBtn}
              onPress={() => handlePreset('ws://127.0.0.1:8765')}
            />
            <PrimaryButton
              title="Cloud Production"
              variant="outline"
              style={styles.presetBtn}
              onPress={() => handlePreset('wss://remotecontrol.sushrutmakes.qzz.io')}
            />
          </View>
        </Card>

        {/* STUN / TURN NAT Traversal */}
        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>WebRTC ICE Servers</Text>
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

        {/* Accessibility Remote Control Guide */}
        <Card variant="elevated" style={styles.accessCard}>
          <Text style={styles.accessTitle}>📱 Android Remote Control Setup</Text>
          <Text style={styles.accessDesc}>
            To allow the Desktop PC to click, swipe, and control this phone:
          </Text>
          <View style={styles.stepsList}>
            <Text style={styles.stepItem}>1. Install standalone APK built with Expo EAS.</Text>
            <Text style={styles.stepItem}>2. Go to Android Settings &gt; Accessibility.</Text>
            <Text style={styles.stepItem}>3. Enable "Darpan Remote Control Service".</Text>
            <Text style={styles.stepItem}>4. Host a room and click "Grant Control" when Desktop connects.</Text>
          </View>
        </Card>

        {/* Save & Reset Actions */}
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
            onPress={() => {
              settings.resetDefaults();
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
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  inputGroup: {
    gap: spacing.xs,
  },
  inputLabel: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  input: {
    height: 48,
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
    marginTop: spacing.xs,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  presetBtn: {
    height: 36,
    paddingHorizontal: spacing.sm,
  },
  accessCard: {
    gap: spacing.sm,
    borderColor: colors.primary,
  },
  accessTitle: {
    color: colors.primary,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  accessDesc: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  stepsList: {
    gap: 4,
    marginTop: 4,
  },
  stepItem: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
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
