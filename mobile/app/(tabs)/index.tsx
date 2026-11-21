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
import { Card, PrimaryButton, StatusPill, AppHeader } from '../../src/components';
import { useSessionStore } from '../../src/store/sessionStore';
import { coordinator } from '../../src/services/sessionCoordinator';
import { DarpanNative } from '../../src/services/native/DarpanNative';
import { useRouter } from 'expo-router';

export default function HostTab() {
  const router = useRouter();
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);

  const signalingStatus = useSessionStore((s) => s.signalingStatus);
  const roomId = useSessionStore((s) => s.roomId);
  const role = useSessionStore((s) => s.role);
  const members = useSessionStore((s) => s.members);
  const incomingRequests = useSessionStore((s) => s.incomingControlRequests);

  const isHost = role === 'host';

  const handleCreateRoom = async () => {
    if (signalingStatus !== 'connected') {
      Alert.alert('Signaling Offline', 'Waiting for connection to signaling server.');
      return;
    }
    setLoading(true);

    if (DarpanNative.isAvailable) {
      const granted = await DarpanNative.requestScreenCapture();
      if (!granted) {
        setLoading(false);
        Alert.alert('Permission Denied', 'Screen capture permission is required to host.');
        return;
      }
    }

    coordinator.createRoom(pin ? pin.trim() : undefined);
    setTimeout(() => {
      setLoading(false);
      router.push('/host-session');
    }, 600);
  };

  const handleStopSharing = () => {
    coordinator.leaveRoom();
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title="Darpan Host"
        subtitle="Share phone screen & allow Desktop control"
        status={signalingStatus}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {isHost ? (
          /* Active Host Card */
          <Card variant="elevated" style={styles.activeCard}>
            <View style={styles.roomHeader}>
              <Text style={styles.roomLabel}>Active Room Code</Text>
              <StatusPill status="connected" label="Hosting Screen" />
            </View>

            <Text style={styles.roomCodeText}>{roomId}</Text>

            <Text style={styles.helperText}>
              Enter this Room Code on Darpan Desktop to view and control this device.
            </Text>

            {/* Connected Members */}
            <View style={styles.membersSection}>
              <Text style={styles.sectionTitle}>Connected Desktop Peers ({members.length})</Text>
              {members.length === 0 ? (
                <Text style={styles.mutedText}>Waiting for desktop to join room...</Text>
              ) : (
                members.map((m) => (
                  <View key={m.device_id} style={styles.memberRow}>
                    <View>
                      <Text style={styles.memberName}>{m.display_name}</Text>
                      <Text style={styles.memberRole}>{m.role} • {m.control_state}</Text>
                    </View>
                    {m.control_state === 'control_granted' ? (
                      <PrimaryButton
                        title="Revoke Control"
                        variant="danger"
                        style={styles.controlBtn}
                        onPress={() => coordinator.revokeControl(m.device_id)}
                      />
                    ) : (
                      <PrimaryButton
                        title="Grant Control"
                        variant="primary"
                        style={styles.controlBtn}
                        onPress={() => coordinator.grantControl(m.device_id)}
                      />
                    )}
                  </View>
                ))
              )}
            </View>

            {/* Pending Control Requests */}
            {incomingRequests.length > 0 && (
              <View style={styles.requestsBox}>
                <Text style={styles.requestAlertTitle}>⚠️ Desktop Requesting Remote Control</Text>
                {incomingRequests.map((req) => (
                  <View key={req.deviceId} style={styles.requestItem}>
                    <Text style={styles.reqText}>{req.displayName} wants to control this phone.</Text>
                    <View style={styles.reqActions}>
                      <PrimaryButton
                        title="Grant Control"
                        variant="primary"
                        style={styles.reqBtn}
                        onPress={() => coordinator.grantControl(req.deviceId)}
                      />
                    </View>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.actionRow}>
              <PrimaryButton
                title="View Live Host Canvas"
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
          /* Create Room Form */
          <Card style={styles.card}>
            <Text style={styles.cardTitle}>Start Phone Screen Share</Text>
            <Text style={styles.cardDesc}>
              Host this Android device so you can view the phone on your Desktop PC and remotely control Android apps via accessibility gestures.
            </Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Room Security PIN (Optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="4-digit PIN (e.g. 1234)"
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

        {/* Info Card */}
        <Card variant="outlined" style={styles.infoCard}>
          <Text style={styles.infoTitle}>💡 Desktop Remote Control Feature</Text>
          <Text style={styles.infoText}>
            When desktop joins as controller, mouse clicks and swipes on Darpan Desktop are sent over the <Text style={styles.highlight}>darpan.control</Text> WebRTC channel and injected on this Android device using Accessibility gestures.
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
    borderColor: colors.primary,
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
  roomHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roomLabel: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  roomCodeText: {
    fontSize: 36,
    fontWeight: typography.fontWeights.bold,
    color: colors.primary,
    letterSpacing: 4,
    textAlign: 'center',
    marginVertical: spacing.sm,
  },
  helperText: {
    fontSize: typography.fontSizes.xs,
    color: colors.textMuted,
    textAlign: 'center',
  },
  membersSection: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: spacing.md,
  },
  sectionTitle: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textSecondary,
  },
  memberRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.backgroundInput,
    padding: spacing.md,
    borderRadius: borderRadius.md,
  },
  memberName: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
  },
  memberRole: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
  },
  controlBtn: {
    height: 36,
    paddingHorizontal: spacing.md,
  },
  requestsBox: {
    backgroundColor: colors.warningBg,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.warning,
    gap: spacing.sm,
  },
  requestAlertTitle: {
    color: colors.warning,
    fontWeight: typography.fontWeights.bold,
    fontSize: typography.fontSizes.sm,
  },
  requestItem: {
    gap: spacing.xs,
  },
  reqText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  reqActions: {
    flexDirection: 'row',
    marginTop: spacing.xs,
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
    height: 48,
    backgroundColor: colors.backgroundInput,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: typography.fontSizes.md,
  },
  createBtn: {
    marginTop: spacing.sm,
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.sm,
  },
  infoCard: {
    gap: spacing.sm,
  },
  infoTitle: {
    color: colors.primary,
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
    fontWeight: typography.fontWeights.semibold,
  },
});
