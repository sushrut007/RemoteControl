import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  LayoutChangeEvent,
  AppState,
  Linking,
  PermissionsAndroid,
  Platform,
  TouchableOpacity,
} from 'react-native';
import { useRouter } from 'expo-router';
import { colors, spacing, typography, borderRadius } from '../src/theme';
import { Card, PrimaryButton, StatusPill, SmoothFrameImage } from '../src/components';
import { useSessionStore } from '../src/store/sessionStore';
import { coordinator } from '../src/services/sessionCoordinator';
import { DarpanNative } from '../src/services/native/DarpanNative';
import { computeContainRect, mapNormalizedToPoint } from '../src/utils/touchMapping';

export default function HostSessionScreen() {
  const router = useRouter();
  const [previewLayout, setPreviewLayout] = useState({ width: 0, height: 0 });

  const roomId = useSessionStore((s) => s.roomId);
  const members = useSessionStore((s) => s.members);
  const touchIndicators = useSessionStore((s) => s.activeTouchIndicators);
  const previewBase64 = useSessionStore((s) => s.previewBase64);
  const streamWidth = useSessionStore((s) => s.streamWidth);
  const streamHeight = useSessionStore((s) => s.streamHeight);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);
  const screenShareActive = useSessionStore((s) => s.screenShareActive);
  const capturePausedBySystem = useSessionStore((s) => s.capturePausedBySystem);
  const accessibilityGranted = useSessionStore((s) => s.accessibilityGranted);
  const hostAudioStreamEnabled = useSessionStore((s) => s.hostAudioStreamEnabled);
  const hostSpeakerMode = useSessionStore((s) => s.hostSpeakerMode);
  const hostAudioPermGranted = useSessionStore((s) => s.hostAudioPermissionGranted);
  const hostAudioSilenceWhileMuted = useSessionStore((s) => s.hostAudioSilenceWhileMuted);
  const incomingRequests = useSessionStore((s) => s.incomingControlRequests);
  const setAccessibilityGranted = useSessionStore((s) => s.setAccessibilityGranted);
  const setCapturePausedBySystem = useSessionStore((s) => s.setCapturePausedBySystem);

  const desktopPeer = members.find((m) => m.role !== 'host');

  useEffect(() => {
    const syncNativeState = async () => {
      if (!DarpanNative.isAvailable) return;
      const granted = await DarpanNative.isAccessibilityGranted();
      setAccessibilityGranted(granted);

      const captureActive = await DarpanNative.isHostCaptureActive();
      const locked = await DarpanNative.isDeviceLocked();
      if (!captureActive && !locked && useSessionStore.getState().role === 'host') {
        setCapturePausedBySystem(true);
        await coordinator.resumeHostCapture();
      }
      const audioState = await DarpanNative.getAudioState();
      if (audioState) {
        useSessionStore.getState().setHostAudioState(audioState);
      }
    };
    syncNativeState();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncNativeState();
      }
    });
    return () => sub.remove();
  }, [setAccessibilityGranted, setCapturePausedBySystem]);

  useEffect(() => {
    if (!capturePausedBySystem || AppState.currentState !== 'active') return;
    let cancelled = false;
    (async () => {
      const locked = await DarpanNative.isDeviceLocked();
      if (!cancelled && !locked) {
        coordinator.resumeHostCapture();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [capturePausedBySystem]);

  const handleRequestAudioPermission = async () => {
    if (Platform.OS !== 'android') return;
    try {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      coordinator.refreshAudioPermission();
    } catch (_) {}
  };

  const handleStopHosting = () => {
    coordinator.leaveRoom();
    router.replace('/(tabs)');
  };

  const handleTogglePauseShare = () => {
    coordinator.setScreenShareActive(!screenShareActive);
  };

  const handlePreviewLayout = (e: LayoutChangeEvent) => {
    setPreviewLayout({
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    });
  };

  const containRect = computeContainRect(
    previewLayout.width,
    previewLayout.height,
    streamWidth,
    streamHeight
  );

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card variant="elevated" style={styles.statusCard}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.roomCodeLabel}>Active Room</Text>
              <Text style={styles.roomCode}>{roomId || '---'}</Text>
            </View>
            <StatusPill
              status={!screenShareActive ? 'disconnected' : rtcConnected ? 'connected' : 'connecting'}
              label={!screenShareActive ? 'Paused' : rtcConnected ? 'Streaming' : 'Waiting'}
            />
          </View>

          <Text style={styles.hintText}>
            Join with this room code on Darpan Desktop to view this device and send remote input.
          </Text>

          <View style={styles.actionRow}>
            <PrimaryButton
              title={screenShareActive ? 'Pause Sharing' : 'Resume Sharing'}
              variant={screenShareActive ? 'outline' : 'primary'}
              style={styles.flexBtn}
              onPress={handleTogglePauseShare}
            />
            <PrimaryButton
              title="File Transfer"
              variant="outline"
              style={styles.flexBtn}
              onPress={() => router.push('/(tabs)/files')}
            />
          </View>
        </Card>

        {DarpanNative.isAvailable && (
          <Card style={styles.statusCard}>
            <View style={styles.cardHeader}>
              <Text style={styles.canvasTitle}>Media Audio & Phone Speaker</Text>
              <StatusPill
                status={hostAudioPermGranted && hostAudioStreamEnabled ? 'connected' : 'disconnected'}
                label={!hostAudioPermGranted ? 'No Permission' : hostAudioStreamEnabled ? 'Streaming to PC' : 'Audio Off'}
              />
            </View>

            {!hostAudioPermGranted ? (
              <View style={styles.audioPermBox}>
                <Text style={styles.accessHint}>
                  Grant Microphone/Audio permission so Darpan can forward video & app sound to Desktop.
                </Text>
                <PrimaryButton
                  title="Enable Audio Sharing"
                  variant="primary"
                  style={styles.btn}
                  onPress={handleRequestAudioPermission}
                />
              </View>
            ) : (
              <>
                <Text style={styles.touchAreaSub}>
                  Choose phone speaker output while listening on PC (Quiet uses ~1% phone volume + boosted PC audio):
                </Text>
                <View style={styles.speakerRow}>
                  {([
                    { mode: 0 as const, label: 'Normal' },
                    { mode: 1 as const, label: 'Quiet (1%)' },
                    { mode: 2 as const, label: 'Muted (0%)' },
                  ]).map((item) => {
                    const active = hostSpeakerMode === item.mode;
                    return (
                      <TouchableOpacity
                        key={item.mode}
                        style={[styles.speakerChip, active && styles.speakerChipActive]}
                        onPress={() => coordinator.setHostSpeakerMode(item.mode)}
                      >
                        <Text style={[styles.speakerChipText, active && styles.speakerChipTextActive]}>
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {hostAudioSilenceWhileMuted && hostSpeakerMode === 2 && (
                  <Text style={styles.accessHint}>
                    Android silenced internal playback capture at 0%. Tap Quiet (1%) to silence the speaker and hear full sound on PC.
                  </Text>
                )}
              </>
            )}
          </Card>
        )}

        {DarpanNative.isAvailable && capturePausedBySystem && (
          <Card variant="outlined" style={styles.accessCard}>
            <Text style={styles.accessTitle}>Screen Capture Paused by Device Lock</Text>
            <Text style={styles.accessHint}>
              Your room is still connected. Tap Resume Capture to restart screen sharing to the Desktop peer.
            </Text>
            <PrimaryButton
              title="Resume Screen Capture"
              variant="primary"
              style={styles.btn}
              onPress={() => coordinator.resumeHostCapture()}
            />
          </Card>
        )}

        {DarpanNative.isAvailable && !accessibilityGranted && (
          <Card variant="outlined" style={styles.accessCard}>
            <Text style={styles.accessTitle}>Accessibility Permission Required</Text>
            <Text style={styles.accessHint}>
              If Android shows "App was denied access" (Restricted Setting):{'\n'}
              1. Open App Info, tap the top-right menu, and select Allow restricted settings.{'\n'}
              2. Open Accessibility Settings and turn on Darpan Remote Control Service.
            </Text>
            <View style={styles.actionRow}>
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
          </Card>
        )}

        {incomingRequests.length > 0 && (
          <Card variant="elevated" style={styles.requestCard}>
            <Text style={styles.requestTitle}>Remote Control Requested</Text>
            {incomingRequests.map((req) => (
              <View key={req.deviceId} style={styles.peerRow}>
                <Text style={styles.peerName}>{req.displayName} requested control</Text>
                <PrimaryButton
                  title="Grant"
                  variant="primary"
                  style={styles.btn}
                  onPress={() => coordinator.grantControl(req.deviceId)}
                />
              </View>
            ))}
          </Card>
        )}

        <Card style={styles.canvasCard}>
          <View style={styles.previewHeader}>
            <Text style={styles.canvasTitle}>Local Screen Preview</Text>
            <View style={styles.resPill}>
              <Text style={styles.resBadge}>
                {streamWidth && streamHeight ? `${streamWidth}x${streamHeight}` : 'Capturing'}
              </Text>
            </View>
          </View>

          <View style={styles.touchArea} onLayout={handlePreviewLayout}>
            {previewBase64 && screenShareActive ? (
              <SmoothFrameImage uri={previewBase64} style={styles.previewImage} />
            ) : (
              <View style={styles.previewPlaceholder}>
                <Text style={styles.touchAreaHint}>
                  {screenShareActive ? 'Starting screen capture...' : 'Screen sharing paused'}
                </Text>
                <Text style={styles.touchAreaSub}>
                  {screenShareActive
                    ? 'Captured frames will appear here momentarily'
                    : 'Tap Resume Sharing to continue broadcasting'}
                </Text>
              </View>
            )}

            {touchIndicators.map((ind) => {
              const pt = mapNormalizedToPoint(ind.nx, ind.ny, containRect);
              return (
                <View
                  key={ind.id}
                  pointerEvents="none"
                  style={[
                    styles.ripple,
                    {
                      left: Math.max(0, pt.x - 16),
                      top: Math.max(0, pt.y - 16),
                    },
                  ]}
                >
                  <View style={styles.rippleInner} />
                </View>
              );
            })}
          </View>
        </Card>

        <Card style={styles.peerCard}>
          <Text style={styles.peerCardTitle}>Connected Controller</Text>
          {desktopPeer ? (
            <View style={styles.peerRow}>
              <View style={styles.peerMeta}>
                <Text style={styles.peerName}>{desktopPeer.display_name}</Text>
                <Text style={styles.peerState}>
                  {desktopPeer.control_state === 'control_granted' ? 'Control granted' : 'View only'}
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
    color: colors.textMuted,
    fontSize: typography.fontSizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  roomCode: {
    color: colors.text,
    fontSize: typography.fontSizes.xxl,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 2,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  hintText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  flexBtn: {
    flex: 1,
    height: 40,
  },
  accessCard: {
    gap: spacing.sm,
    borderColor: 'rgba(234, 179, 8, 0.35)',
    backgroundColor: colors.warningBg,
  },
  accessTitle: {
    color: colors.warning,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  accessHint: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    lineHeight: 19,
  },
  requestCard: {
    gap: spacing.sm,
    borderColor: colors.primary,
  },
  requestTitle: {
    color: colors.primaryLight,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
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
    fontWeight: typography.fontWeights.semibold,
  },
  resPill: {
    backgroundColor: colors.backgroundInput,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  resBadge: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
    fontVariant: ['tabular-nums'],
  },
  touchArea: {
    height: 340,
    backgroundColor: '#050507',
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
    fontWeight: typography.fontWeights.medium,
  },
  touchAreaSub: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.xs,
    textAlign: 'center',
  },
  ripple: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(59, 130, 246, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  rippleInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  peerCard: {
    gap: spacing.sm,
  },
  peerCardTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  peerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  peerMeta: {
    flex: 1,
  },
  peerName: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.medium,
  },
  peerState: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.xs,
    marginTop: 2,
  },
  btn: {
    height: 38,
    paddingHorizontal: spacing.md,
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.sm,
  },
  audioPermBox: {
    gap: spacing.sm,
  },
  speakerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  speakerChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundInput,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speakerChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  speakerChipText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  speakerChipTextActive: {
    color: colors.primaryText,
  },
});
