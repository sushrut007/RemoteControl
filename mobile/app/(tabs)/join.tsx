import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { colors, spacing, typography, borderRadius } from '../../src/theme';
import { Card, PrimaryButton, AppHeader, StatusPill } from '../../src/components';
import { useSessionStore } from '../../src/store/sessionStore';
import { useSettingsStore, RecentRoom } from '../../src/store/settingsStore';
import { coordinator } from '../../src/services/sessionCoordinator';
import { useRouter } from 'expo-router';

export default function JoinTab() {
  const router = useRouter();
  const [roomId, setRoomId] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);

  const signalingStatus = useSessionStore((s) => s.signalingStatus);
  const activeRoomId = useSessionStore((s) => s.roomId);
  const role = useSessionStore((s) => s.role);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);

  const recentRooms = useSettingsStore((s) => s.recentRooms);
  const removeRecentRoom = useSettingsStore((s) => s.removeRecentRoom);

  const isConnectedToRoom = Boolean(activeRoomId && role === 'controller');

  const handleJoin = (targetRoomId?: string, targetPin?: string) => {
    const code = (targetRoomId || roomId).trim().toUpperCase();
    if (code.length < 4) {
      Alert.alert('Invalid Code', 'Please enter a valid 5-6 character Room Code.');
      return;
    }

    if (signalingStatus !== 'connected') {
      Alert.alert('Signaling Offline', 'Waiting for connection to signaling server.');
      return;
    }

    setLoading(true);
    coordinator.joinRoom(code, targetPin || (pin ? pin.trim() : undefined));

    setTimeout(() => {
      setLoading(false);
      router.push('/session');
    }, 800);
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title="Control PC"
        subtitle="Connect to Windows Desktop"
        status={signalingStatus}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Active Session Shortcut */}
        {isConnectedToRoom && (
          <Card variant="elevated" style={styles.activeBanner}>
            <View style={styles.bannerHeader}>
              <View>
                <Text style={styles.bannerTitle}>Connected to {activeRoomId}</Text>
                <Text style={styles.bannerSub}>
                  {rtcConnected ? 'WebRTC P2P active' : 'Waiting for host screen stream'}
                </Text>
              </View>
              <StatusPill status={rtcConnected ? 'connected' : 'connecting'} />
            </View>
            <PrimaryButton
              title="Open Remote Desktop Screen"
              onPress={() => router.push('/session')}
            />
          </Card>
        )}

        {/* Join Form */}
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Join Desktop Room</Text>
          <Text style={styles.cardDesc}>
            Enter the Room Code shown on your Darpan Desktop app to view and control the PC screen.
          </Text>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Room Code</Text>
            <TextInput
              style={styles.roomCodeInput}
              placeholder="e.g. A9B2X"
              placeholderTextColor={colors.textMuted}
              value={roomId}
              onChangeText={(text) => setRoomId(text.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={8}
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Room PIN (Optional)</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter PIN if host set one"
              placeholderTextColor={colors.textMuted}
              value={pin}
              onChangeText={setPin}
              keyboardType="numeric"
              maxLength={8}
            />
          </View>

          <PrimaryButton
            title="Connect & Control PC"
            loading={loading}
            onPress={() => handleJoin()}
            style={styles.joinBtn}
          />
        </Card>

        {/* Recent Rooms */}
        {recentRooms.length > 0 && (
          <View style={styles.recentSection}>
            <Text style={styles.recentTitle}>Recent Rooms</Text>
            {recentRooms.map((room: RecentRoom) => (
              <View key={room.roomId} style={styles.recentItem}>
                <TouchableOpacity
                  style={styles.recentInfo}
                  onPress={() => handleJoin(room.roomId, room.pin)}
                >
                  <Text style={styles.recentCode}>{room.roomId}</Text>
                  <Text style={styles.recentDate}>
                    {new Date(room.lastConnected).toLocaleDateString()}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.removeBtn}
                  onPress={() => removeRecentRoom(room.roomId)}
                >
                  <Text style={styles.removeText}>✕</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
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
  activeBanner: {
    gap: spacing.md,
    borderColor: colors.primary,
  },
  bannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bannerTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  bannerSub: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  card: {
    gap: spacing.md,
  },
  cardTitle: {
    fontSize: typography.fontSizes.xl,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  cardDesc: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  inputGroup: {
    gap: spacing.xs,
  },
  inputLabel: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  roomCodeInput: {
    height: 52,
    backgroundColor: colors.backgroundInput,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.primary,
    fontSize: 22,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 2,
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
  joinBtn: {
    marginTop: spacing.sm,
  },
  recentSection: {
    gap: spacing.sm,
  },
  recentTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textSecondary,
  },
  recentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.backgroundElevated,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  recentInfo: {
    flex: 1,
  },
  recentCode: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  recentDate: {
    fontSize: typography.fontSizes.xs,
    color: colors.textMuted,
  },
  removeBtn: {
    padding: spacing.sm,
  },
  removeText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.md,
  },
});
