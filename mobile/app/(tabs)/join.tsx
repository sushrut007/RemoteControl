import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, borderRadius } from '../../src/theme';
import { Card, PrimaryButton, AppHeader, StatusPill } from '../../src/components';
import { useSessionStore } from '../../src/store/sessionStore';
import { useSettingsStore, RecentRoom } from '../../src/store/settingsStore';
import { coordinator } from '../../src/services/sessionCoordinator';
import { DarpanNative } from '../../src/services/native/DarpanNative';
import { useRouter, useLocalSearchParams } from 'expo-router';

export default function JoinTab() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; asHost?: string }>();
  const [roomId, setRoomId] = useState(params.code ? String(params.code).toUpperCase() : '');
  const [pin, setPin] = useState('');
  const [joinAsHost, setJoinAsHost] = useState(params.asHost === '1');
  const [loading, setLoading] = useState(false);
  const awaitingJoinRef = useRef(false);

  const signalingStatus = useSessionStore((s) => s.signalingStatus);
  const activeRoomId = useSessionStore((s) => s.roomId);
  const role = useSessionStore((s) => s.role);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);
  const lastError = useSessionStore((s) => s.lastError);

  const recentRooms = useSettingsStore((s) => s.recentRooms);
  const removeRecentRoom = useSettingsStore((s) => s.removeRecentRoom);

  const isConnectedToRoom = Boolean(activeRoomId && role === 'controller');

  useEffect(() => {
    if (params.code) {
      setRoomId(String(params.code).toUpperCase());
      setJoinAsHost(params.asHost === '1');
    }
  }, [params.code, params.asHost]);

  useEffect(() => {
    if (awaitingJoinRef.current && activeRoomId && role === 'controller') {
      awaitingJoinRef.current = false;
      setLoading(false);
      router.push('/session');
    } else if (awaitingJoinRef.current && activeRoomId && role === 'host') {
      awaitingJoinRef.current = false;
      setLoading(false);
      router.push('/host-session');
    }
  }, [activeRoomId, role, router]);

  useEffect(() => {
    if (awaitingJoinRef.current && lastError) {
      awaitingJoinRef.current = false;
      setLoading(false);
      if (!activeRoomId && DarpanNative.isAvailable) {
        DarpanNative.stopSession();
      }
      Alert.alert('Unable to Join Room', lastError);
    }
  }, [lastError, activeRoomId]);

  const handleJoin = async (
    targetRoomId?: string,
    targetPin?: string,
    targetRole: 'host' | 'controller' = joinAsHost ? 'host' : 'controller'
  ) => {
    const code = (targetRoomId || roomId).trim().toUpperCase();
    if (code.length < 4) {
      Alert.alert('Invalid Code', 'Please enter a valid 5–6 character Room Code.');
      return;
    }

    if (signalingStatus !== 'connected') {
      Alert.alert('Signaling Offline', 'Waiting for connection to signaling server.');
      return;
    }

    setLoading(true);
    if (targetRole === 'host') {
      const granted = await coordinator.ensureHostCaptureReady();
      if (!granted) {
        setLoading(false);
        Alert.alert('Permission Denied', 'Screen capture permission is required to host.');
        return;
      }
    }

    awaitingJoinRef.current = true;
    coordinator.joinRoom(code, targetPin || (pin ? pin.trim() : undefined), targetRole);
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title="Control PC"
        subtitle="Connect to Windows Desktop"
        status={signalingStatus}
      />

      <ScrollView contentContainerStyle={styles.content}>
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
              title="Open Remote Desktop"
              onPress={() => router.push('/session')}
            />
          </Card>
        )}

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Join Desktop Room</Text>
          <Text style={styles.cardDesc}>
            Enter the room code displayed on Darpan Desktop to view and control the PC.
          </Text>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Room Code</Text>
            <TextInput
              style={styles.roomCodeInput}
              placeholder="e.g. A9B2X"
              placeholderTextColor={colors.textMuted}
              value={roomId}
              onChangeText={(text) => {
                setRoomId(text.toUpperCase());
                setJoinAsHost(false);
              }}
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
            title={joinAsHost ? 'Rejoin & Share Screen as Host' : 'Connect & Control PC'}
            loading={loading}
            onPress={() => handleJoin()}
            style={styles.joinBtn}
          />
        </Card>

        {recentRooms.length > 0 && (
          <View style={styles.recentSection}>
            <Text style={styles.recentTitle}>Recent Rooms</Text>
            {recentRooms.map((room: RecentRoom) => (
              <View key={room.roomId} style={styles.recentItem}>
                <View style={styles.recentInfo}>
                  <Text style={styles.recentCode}>{room.roomId}</Text>
                  <Text style={styles.recentDate}>
                    {room.role === 'host' ? 'Hosted' : 'Joined'}
                    {room.pinRequired ? ' · PIN' : ''}
                    {' · '}
                    {new Date(room.lastConnected).toLocaleDateString()}
                  </Text>
                </View>
                <PrimaryButton
                  title={room.pinRequired && !room.pin ? 'Join...' : 'Rejoin'}
                  variant="outline"
                  style={styles.rejoinBtn}
                  onPress={() => {
                    if (room.pinRequired && !room.pin) {
                      setRoomId(room.roomId);
                      setJoinAsHost(room.role === 'host');
                    } else {
                      handleJoin(room.roomId, room.pin, room.role === 'host' ? 'host' : 'controller');
                    }
                  }}
                />
                <TouchableOpacity
                  style={styles.removeBtn}
                  onPress={() => removeRecentRoom(room.roomId)}
                >
                  <Ionicons name="close-outline" size={18} color={colors.textMuted} />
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
    borderColor: colors.borderLight,
  },
  bannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bannerTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.semibold,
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
    fontWeight: typography.fontWeights.semibold,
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
    height: 50,
    backgroundColor: colors.backgroundInput,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 20,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 3,
    fontVariant: ['tabular-nums'],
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
  joinBtn: {
    marginTop: spacing.xs,
  },
  recentSection: {
    gap: spacing.sm,
  },
  recentTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  recentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.backgroundElevated,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  rejoinBtn: {
    height: 32,
    paddingHorizontal: spacing.md,
  },
  recentInfo: {
    flex: 1,
  },
  recentCode: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  recentDate: {
    fontSize: typography.fontSizes.xs,
    color: colors.textMuted,
  },
  removeBtn: {
    padding: spacing.xs,
  },
});
