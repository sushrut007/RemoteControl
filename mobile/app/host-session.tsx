import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { colors, spacing, typography, borderRadius } from '../src/theme';
import { Card, PrimaryButton, StatusPill } from '../src/components';
import { useSessionStore } from '../src/store/sessionStore';
import { coordinator } from '../src/services/sessionCoordinator';

export default function HostSessionScreen() {
  const router = useRouter();

  const roomId = useSessionStore((s) => s.roomId);
  const members = useSessionStore((s) => s.members);
  const touchIndicators = useSessionStore((s) => s.activeTouchIndicators);

  const desktopPeer = members.find((m) => m.role !== 'host');

  const handleStopHosting = () => {
    coordinator.leaveRoom();
    router.replace('/(tabs)');
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Host Status Card */}
        <Card variant="elevated" style={styles.statusCard}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.roomCodeLabel}>Active Room</Text>
              <Text style={styles.roomCode}>{roomId}</Text>
            </View>
            <StatusPill status="connected" label="Broadcasting" />
          </View>

          <Text style={styles.hintText}>
            Darpan Desktop can now receive this phone's screen and send remote clicks & gestures.
          </Text>
        </Card>

        {/* Live Touch Feedback Canvas */}
        <Card style={styles.canvasCard}>
          <Text style={styles.canvasTitle}>Remote Touch Monitor (Desktop Input)</Text>
          <Text style={styles.canvasSub}>
            Incoming clicks and swipes from the desktop application appear live on this surface:
          </Text>

          <View style={styles.touchArea}>
            <Text style={styles.touchAreaHint}>Active Gesture Injection Area</Text>

            {touchIndicators.map((ind) => (
              <View
                key={ind.id}
                style={[
                  styles.ripple,
                  { left: Math.min(280, Math.max(10, ind.x)), top: Math.min(200, Math.max(10, ind.y)) },
                ]}
              >
                <View style={styles.rippleInner} />
              </View>
            ))}
          </View>
        </Card>

        {/* Desktop Peer Control Permissions */}
        <Card style={styles.peerCard}>
          <Text style={styles.peerCardTitle}>Desktop Controller</Text>
          {desktopPeer ? (
            <View style={styles.peerRow}>
              <View>
                <Text style={styles.peerName}>{desktopPeer.display_name}</Text>
                <Text style={styles.peerState}>
                  Control State: {desktopPeer.control_state === 'control_granted' ? 'Allowed' : 'View Only'}
                </Text>
              </View>

              {desktopPeer.control_state === 'control_granted' ? (
                <PrimaryButton
                  title="Revoke Control"
                  variant="danger"
                  style={styles.btn}
                  onPress={() => coordinator.revokeControl(desktopPeer.device_id)}
                />
              ) : (
                <PrimaryButton
                  title="Grant Control"
                  variant="primary"
                  style={styles.btn}
                  onPress={() => coordinator.grantControl(desktopPeer.device_id)}
                />
              )}
            </View>
          ) : (
            <Text style={styles.mutedText}>No desktop peer has joined yet.</Text>
          )}
        </Card>

        <PrimaryButton
          title="Stop Screen Sharing"
          variant="danger"
          onPress={handleStopHosting}
        />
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
  statusCard: {
    gap: spacing.md,
    borderColor: colors.primary,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roomCodeLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
  },
  roomCode: {
    fontSize: 28,
    fontWeight: typography.fontWeights.bold,
    color: colors.primary,
    letterSpacing: 2,
  },
  hintText: {
    fontSize: typography.fontSizes.xs,
    color: colors.textMuted,
    lineHeight: 18,
  },
  canvasCard: {
    gap: spacing.sm,
  },
  canvasTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  canvasSub: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
  },
  touchArea: {
    height: 240,
    backgroundColor: '#000000',
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  touchAreaHint: {
    color: colors.textDisabled,
    fontSize: typography.fontSizes.xs,
  },
  ripple: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 173, 181, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  rippleInner: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.primary,
  },
  peerCard: {
    gap: spacing.sm,
  },
  peerCardTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  peerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.backgroundInput,
    padding: spacing.md,
    borderRadius: borderRadius.md,
  },
  peerName: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
  },
  peerState: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  btn: {
    height: 36,
    paddingHorizontal: spacing.md,
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.sm,
  },
});
