import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Alert,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, borderRadius } from '../../src/theme';
import { Card, PrimaryButton, StatusPill, AppHeader } from '../../src/components';
import { useSessionStore } from '../../src/store/sessionStore';
import { useSettingsStore, RecentRoom } from '../../src/store/settingsStore';
import { coordinator } from '../../src/services/sessionCoordinator';
import { DarpanNative } from '../../src/services/native/DarpanNative';
import { useRouter } from 'expo-router';

export default function HostTab() {
  const router = useRouter();
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const awaitingHostRoomRef = useRef(false);

  const signalingStatus = useSessionStore((s) => s.signalingStatus);
  const roomId = useSessionStore((s) => s.roomId);
  const role = useSessionStore((s) => s.role);
  const members = useSessionStore((s) => s.members);
  const incomingRequests = useSessionStore((s) => s.incomingControlRequests);
  const lastError = useSessionStore((s) => s.lastError);
  const recentRooms = useSettingsStore((s) => s.recentRooms);
  const removeRecentRoom = useSettingsStore((s) => s.removeRecentRoom);

  const isHost = role === 'host';

  useEffect(() => {
    if (awaitingHostRoomRef.current && isHost && roomId) {
      awaitingHostRoomRef.current = false;
      setLoading(false);
      router.push('/host-session');
    }
  }, [isHost, roomId, router]);

  useEffect(() => {
    if (awaitingHostRoomRef.current && lastError) {
      awaitingHostRoomRef.current = false;
      setLoading(false);
      DarpanNative.stopSession();
      Alert.alert('Host Error', lastError);
    }
  }, [lastError]);

  const handleCreateRoom = async () => {
    if (signalingStatus !== 'connected') {
      Alert.alert('Signaling Offline', 'Waiting for connection to signaling server.');
      return;
    }
    setLoading(true);

    if (Platform.OS === 'android') {
      if (Platform.Version >= 33) {
        try {
          await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        } catch (_) {}
      }
      if (Platform.Version >= 29) {
        try {
          await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
        } catch (_) {}
      }
    }

    if (DarpanNative.isAvailable) {
      const granted = await DarpanNative.requestScreenCapture();
      if (!granted) {
        setLoading(false);
        Alert.alert('Permission Denied', 'Screen capture permission is required to host.');
        return;
      }
    }

    awaitingHostRoomRef.current = true;
    coordinator.createRoom(pin ? pin.trim() : undefined);
  };

  const handleRejoinRecentRoom = async (recent: RecentRoom) => {
    if (signalingStatus !== 'connected') {
      Alert.alert('Signaling Offline', 'Waiting for connection to signaling server.');
      return;
    }
    if (recent.role === 'host') {
      if (recent.pinRequired && !recent.pin) {
        router.push({
          pathname: '/(tabs)/join',
          params: { code: recent.roomId, asHost: '1' },
        });
        return;
      }
      setLoading(true);
      const granted = await coordinator.ensureHostCaptureReady();
      if (!granted) {
        setLoading(false);
        Alert.alert('Permission Denied', 'Screen capture permission is required to host.');
        return;
      }
      awaitingHostRoomRef.current = true;
      coordinator.joinRoom(recent.roomId, recent.pin, 'host');
      return;
    }
    if (recent.pinRequired && !recent.pin) {
      router.push({
        pathname: '/(tabs)/join',
        params: { code: recent.roomId },
      });
      return;
    }
    coordinator.joinRoom(recent.roomId, recent.pin, 'controller');
    router.push('/(tabs)/join');
  };

  const handleStopSharing = () => {
    awaitingHostRoomRef.current = false;
    setLoading(false);
    coordinator.leaveRoom();
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title="Host Device"
        subtitle="Share screen and allow Desktop control"
        status={signalingStatus}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {isHost ? (
          <Card variant="elevated" style={styles.activeCard}>
            <View style={styles.roomHeader}>
              <Text style={styles.roomLabel}>Active Room Code</Text>
              <StatusPill status="connected" label="Hosting" />
            </View>

            <Text style={styles.roomCodeText}>{roomId}</Text>

            <Text style={styles.helperText}>
              Enter this code on Darpan Desktop to view and control this phone.
            </Text>

            <View style={styles.membersSection}>
              <Text style={styles.sectionTitle}>Participants ({members.length})</Text>
              {members.length === 0 ? (
                <Text style={styles.mutedText}>Waiting for desktop to join...</Text>
              ) : (
                members.map((m) => (
                  <View key={m.device_id} style={styles.memberRow}>
                    <View style={styles.memberMeta}>
                      <Text style={styles.memberName}>{m.display_name}</Text>
                      <Text style={styles.memberRole}>{m.role} · {m.control_state}</Text>
                    </View>
                    {m.control_state === 'control_granted' ? (
                      <PrimaryButton
                        title="Revoke"
                        variant="danger"
                        style={styles.controlBtn}
                        onPress={() => coordinator.revokeControl(m.device_id)}
                      />
                    ) : (
                      <PrimaryButton
                        title="Grant"
                        variant="primary"
                        style={styles.controlBtn}
                        onPress={() => coordinator.grantControl(m.device_id)}
                      />
                    )}
                  </View>
                ))
              )}
            </View>

            {incomingRequests.length > 0 && (
              <View style={styles.requestsBox}>
                <Text style={styles.requestAlertTitle}>Remote Control Request</Text>
                {incomingRequests.map((req) => (
                  <View key={req.deviceId} style={styles.requestItem}>
                    <Text style={styles.reqText}>{req.displayName} wants to control this device.</Text>
                    <PrimaryButton
                      title="Grant Control"
                      variant="primary"
                      style={styles.reqBtn}
                      onPress={() => coordinator.grantControl(req.deviceId)}
                    />
                  </View>
                ))}
              </View>
            )}

            <View style={styles.actionRow}>
              <PrimaryButton
                title="Open Host View"
                variant="outline"
                style={styles.flexBtn}
                onPress={() => router.push('/host-session')}
              />
              <PrimaryButton
                title="Stop Sharing"
                variant="danger"
                style={styles.flexBtn}
                onPress={handleStopSharing}
              />
            </View>
          </Card>
        ) : (
          <Card style={styles.card}>
            <Text style={styles.cardTitle}>Share Phone Screen</Text>
            <Text style={styles.cardDesc}>
              Create a room so your Desktop PC can view this screen and perform clicks, swipes, and file transfers.
            </Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Security PIN (Optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="4–8 digit PIN"
                placeholderTextColor={colors.textMuted}
                value={pin}
                onChangeText={setPin}
                keyboardType="numeric"
                maxLength={8}
              />
            </View>

            <PrimaryButton
              title="Start Sharing & Create Room"
              loading={loading}
              onPress={handleCreateRoom}
              style={styles.createBtn}
            />
          </Card>
        )}

        {!isHost && recentRooms.length > 0 && (
          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>Recent Rooms</Text>
            {recentRooms.map((r: RecentRoom) => (
              <View key={r.roomId} style={styles.memberRow}>
                <View style={styles.memberMeta}>
                  <Text style={styles.memberName}>{r.roomId}</Text>
                  <Text style={styles.memberRole}>
                    {r.role === 'host' ? 'Hosted' : 'Joined'}
                    {r.pinRequired ? ' · PIN' : ''}
                    {' · '}
                    {new Date(r.lastConnected).toLocaleDateString()}
                  </Text>
                </View>
                <PrimaryButton
                  title="Rejoin"
                  variant="outline"
                  style={styles.controlBtn}
                  onPress={() => handleRejoinRecentRoom(r)}
                />
                <TouchableOpacity
                  style={styles.removeRecentBtn}
                  onPress={() => removeRecentRoom(r.roomId)}
                >
                  <Ionicons name="close-outline" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            ))}
          </Card>
        )}

        <Card variant="outlined" style={styles.infoCard}>
          <Text style={styles.infoTitle}>Peer-to-Peer Control</Text>
          <Text style={styles.infoText}>
            Input events travel directly over the WebRTC <Text style={styles.highlight}>darpan.control</Text> DataChannel and execute through Android Accessibility gestures when control is granted.
          </Text>
        </Card>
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
  activeCard: {
    gap: spacing.lg,
    borderColor: colors.borderLight,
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
  roomHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roomLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  roomCodeText: {
    fontSize: 32,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
    letterSpacing: 4,
    textAlign: 'center',
    marginVertical: spacing.xs,
    fontVariant: ['tabular-nums'],
  },
  helperText: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  membersSection: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: spacing.md,
  },
  sectionTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  memberRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.backgroundInput,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  memberMeta: {
    flex: 1,
    marginRight: spacing.sm,
  },
  memberName: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.medium,
    color: colors.text,
  },
  memberRole: {
    fontSize: typography.fontSizes.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  controlBtn: {
    height: 36,
    paddingHorizontal: spacing.md,
  },
  removeRecentBtn: {
    padding: spacing.xs,
    marginLeft: spacing.xs,
  },
  requestsBox: {
    backgroundColor: colors.warningBg,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.35)',
    gap: spacing.sm,
  },
  requestAlertTitle: {
    color: colors.warning,
    fontWeight: typography.fontWeights.semibold,
    fontSize: typography.fontSizes.sm,
  },
  requestItem: {
    gap: spacing.sm,
  },
  reqText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  reqBtn: {
    height: 36,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flexBtn: {
    flex: 1,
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
  createBtn: {
    marginTop: spacing.xs,
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.sm,
  },
  infoCard: {
    gap: spacing.xs,
  },
  infoTitle: {
    color: colors.text,
    fontWeight: typography.fontWeights.semibold,
    fontSize: typography.fontSizes.sm,
  },
  infoText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    lineHeight: 18,
  },
  highlight: {
    color: colors.text,
    fontWeight: typography.fontWeights.medium,
  },
});
