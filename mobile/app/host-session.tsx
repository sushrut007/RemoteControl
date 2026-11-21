import React from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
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
  const previewBase64 = useSessionStore((s) => s.previewBase64);
  const streamWidth = useSessionStore((s) => s.streamWidth);
  const streamHeight = useSessionStore((s) => s.streamHeight);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);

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
              <Text style={styles.roomCode}>{roomId || '---'}</Text>
            </View>
            <StatusPill
              status={rtcConnected ? 'connected' : 'connecting'}
              label={rtcConnected ? 'Streaming Live' : 'Broadcasting'}
            />
          </View>

          <Text style={styles.hintText}>
            Darpan Desktop can now receive this phone's screen and send remote clicks & gestures.
          </Text>
        </Card>

        {/* Live Screen Preview & Remote Touch Monitor */}
        <Card style={styles.canvasCard}>
          <View style={styles.previewHeader}>
            <Text style={styles.canvasTitle}>Live Screen Broadcast Preview</Text>
            <Text style={styles.resBadge}>
              {streamWidth && streamHeight ? `${streamWidth}x${streamHeight}` : 'Capturing'}
            </Text>
          </View>

          <View style={styles.touchArea}>
            {previewBase64 ? (
              <Image
                source={{ uri: previewBase64 }}
                style={styles.previewImage}
                resizeMode="contain"
              />
            ) : (
              <View style={styles.previewPlaceholder}>
                <Text style={styles.touchAreaHint}>Screen capture loop active</Text>
                <Text style={styles.touchAreaSub}>Frames will render here when captured</Text>
              </View>
            )}

            {/* Injected touch ripples overlay */}
            {touchIndicators.map((ind) => (
              <View
                key={ind.id}
                style={[
                  styles.ripple,
                  { left: Math.min(260, Math.max(10, ind.x * 0.7)), top: Math.min(320, Math.max(10, ind.y * 0.45)) },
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
              <View style={styles.peerMeta}>
                <Text style={styles.peerName}>{desktopPeer.display_name}</Text>
                <Text style={styles.peerState}>
                  Control: {desktopPeer.control_state === 'control_granted' ? 'Allowed ✓' : 'View Only 👁'}
                </Text>
              </View>

              {desktopPeer.control_state === 'control_granted' ? (
                <PrimaryButton
                  title="Revoke"
                  variant="danger"
                  style={styles.btn}
                  onPress={() => coordinator.revokeControl(desktopPeer.device_id)}
                />
              ) : (
                <PrimaryButton
                  title="Grant"
                  variant="primary"
                  style={styles.btn}
                  onPress={() => coordinator.grantControl(desktopPeer.device_id)}
                />
              )}
            </View>
          ) : (
            <Text style={styles.mutedText}>Waiting for Desktop peer to join...</Text>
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
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roomCodeLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    textTransform: 'uppercase',
  },
  roomCode: {
    color: colors.primary,
    fontSize: typography.fontSizes.xxl,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 2,
  },
  hintText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    lineHeight: 20,
  },
  canvasCard: {
    gap: spacing.sm,
  },
  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  canvasTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  resBadge: {
    color: colors.primary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  touchArea: {
    height: 340,
    backgroundColor: '#0a0f16',
    borderRadius: borderRadius.md,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewPlaceholder: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    gap: 6,
  },
  touchAreaHint: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  touchAreaSub: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.xs,
  },
  ripple: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 173, 181, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    pointerEvents: 'none',
  },
  rippleInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.primary,
  },
  peerCard: {
    gap: spacing.sm,
  },
  peerCardTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  peerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  peerMeta: {
    flex: 1,
  },
  peerName: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  peerState: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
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
