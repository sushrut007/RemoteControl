import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, borderRadius } from '../src/theme';
import { TouchSurface, ControlInputMode } from '../src/components/TouchSurface';
import { VirtualKeyboard } from '../src/components/VirtualKeyboard';
import { StatusPill } from '../src/components/StatusPill';
import { useSessionStore } from '../src/store/sessionStore';
import { coordinator } from '../src/services/sessionCoordinator';
import { ControlProtocol, MouseButton } from '../src/services/protocol/ControlProtocol';

export default function SessionScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [controlMode, setControlMode] = useState<ControlInputMode>('direct');
  const [sensitivity, setSensitivity] = useState<number>(1.35);

  const cursorRef = useRef<{ nx: number; ny: number }>({ nx: 32768, ny: 32768 });

  const previewBase64 = useSessionStore((s) => s.previewBase64);
  const streamWidth = useSessionStore((s) => s.streamWidth);
  const streamHeight = useSessionStore((s) => s.streamHeight);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);
  const controlState = useSessionStore((s) => s.controlState);
  const roomId = useSessionStore((s) => s.roomId);

  const isControlGranted = controlState === 'granted';

  useEffect(() => {
    if (!isControlGranted && rtcConnected) {
      coordinator.requestControl();
    }
  }, [rtcConnected, isControlGranted]);

  const handleSendControl = (bytes: Uint8Array) => {
    coordinator.sendControlPayload(bytes);
  };

  const handleCursorChange = (nx: number, ny: number) => {
    cursorRef.current = { nx, ny };
  };

  const handleToggleControl = () => {
    if (isControlGranted) {
      coordinator.revokeControl(useSessionStore.getState().deviceId);
    } else {
      coordinator.requestControl();
      Alert.alert('Request Sent', 'Approval prompt shown on Desktop screen.');
    }
  };

  const handleQuickClick = (button: MouseButton) => {
    if (!isControlGranted) {
      Alert.alert('Control Required', 'Request control from the Desktop first.');
      return;
    }
    const { nx, ny } = cursorRef.current;
    handleSendControl(ControlProtocol.packMouseMove(nx, ny));
    handleSendControl(ControlProtocol.packMouseButton(button, true, nx, ny));
    setTimeout(() => {
      handleSendControl(ControlProtocol.packMouseButton(button, false, nx, ny));
    }, 35);
  };

  const handleScroll = (delta: number) => {
    if (!isControlGranted) {
      Alert.alert('Control Required', 'Request control from the Desktop first.');
      return;
    }
    const { nx, ny } = cursorRef.current;
    handleSendControl(ControlProtocol.packMouseWheel(delta, nx, ny));
  };

  const cycleSensitivity = () => {
    setSensitivity((prev) => {
      if (prev < 1.2) return 1.35;
      if (prev < 1.8) return 2.0;
      return 1.0;
    });
  };

  const toggleControlMode = () => {
    setControlMode((m) => (m === 'direct' ? 'trackpad' : 'direct'));
  };

  const handleSendKey = (down: boolean, vk: number, extended: boolean = false) => {
    if (!isControlGranted) return;
    handleSendControl(ControlProtocol.packKey(down, vk, extended));
  };

  const handleLeaveSession = () => {
    coordinator.leaveRoom();
    router.replace('/(tabs)/join');
  };

  return (
    <View style={styles.container}>
      {!controlsCollapsed && (
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 6) }]}>
          <View style={styles.topBarLeft}>
            <Text style={styles.roomCodeBadge}>{roomId || '---'}</Text>
            <StatusPill
              status={rtcConnected ? (isControlGranted ? 'granted' : 'connected') : 'connecting'}
              label={isControlGranted ? 'Controlling' : rtcConnected ? 'View Only' : 'Connecting'}
            />
          </View>

          <View style={styles.topBarRight}>
            <TouchableOpacity onPress={() => router.push('/(tabs)/files')} style={styles.barBtn}>
              <Ionicons name="folder-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.barBtnText}>Files</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setControlsCollapsed(true)} style={styles.barBtn}>
              <Ionicons name="expand-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.barBtnText}>Hide</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleLeaveSession} style={styles.exitBtn}>
              <Ionicons name="close-outline" size={15} color="#FCA5A5" />
              <Text style={styles.exitText}>Exit</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <View style={styles.canvasContainer}>
        <TouchSurface
          previewUri={previewBase64}
          streamWidth={streamWidth}
          streamHeight={streamHeight}
          controlEnabled={isControlGranted}
          controlMode={controlMode}
          sensitivity={sensitivity}
          onSendControlPayload={handleSendControl}
          onCursorChange={handleCursorChange}
        />

        {controlsCollapsed && (
          <TouchableOpacity
            onPress={() => setControlsCollapsed(false)}
            style={[styles.restorePill, { top: Math.max(insets.top, 8) }]}
          >
            <Ionicons name="contract-outline" size={14} color={colors.text} />
            <Text style={styles.restoreText}>Controls</Text>
          </TouchableOpacity>
        )}
      </View>

      {!controlsCollapsed && (
        <View style={[styles.bottomDeck, { paddingBottom: Math.max(insets.bottom, 8) }]}>
          <View style={styles.deckRow}>
            <TouchableOpacity
              style={[styles.toolBtn, isControlGranted && styles.toolBtnActive, styles.flexBtn]}
              onPress={handleToggleControl}
            >
              <Ionicons
                name={isControlGranted ? 'checkmark-circle-outline' : 'hand-left-outline'}
                size={14}
                color={isControlGranted ? colors.primaryText : colors.textSecondary}
              />
              <Text style={[styles.toolBtnText, isControlGranted && styles.toolBtnTextActive]} numberOfLines={1}>
                {isControlGranted ? 'Control Granted' : 'Request Control'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.toolBtn, styles.modeBtn]} onPress={toggleControlMode}>
              <Ionicons
                name={controlMode === 'direct' ? 'finger-print-outline' : 'apps-outline'}
                size={14}
                color={colors.textSecondary}
              />
              <Text style={styles.toolBtnText}>
                {controlMode === 'direct' ? 'Direct Touch' : 'Trackpad'}
              </Text>
            </TouchableOpacity>

            {controlMode === 'trackpad' && (
              <TouchableOpacity style={[styles.toolBtn, styles.miniBtn]} onPress={cycleSensitivity}>
                <Text style={styles.toolBtnText}>{sensitivity.toFixed(1)}x</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.toolBtn, showKeyboard && styles.toolBtnActive]}
              onPress={() => setShowKeyboard(!showKeyboard)}
            >
              <Ionicons
                name="keypad-outline"
                size={14}
                color={showKeyboard ? colors.primaryText : colors.textSecondary}
              />
              <Text style={[styles.toolBtnText, showKeyboard && styles.toolBtnTextActive]}>Keys</Text>
            </TouchableOpacity>
          </View>

          {isControlGranted && (
            <View style={styles.deckRow}>
              <TouchableOpacity
                style={[styles.toolBtn, styles.flexBtn]}
                onPress={() => handleQuickClick(MouseButton.LEFT)}
              >
                <Text style={styles.toolBtnText}>Left Click</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.toolBtn, styles.flexBtn]}
                onPress={() => handleQuickClick(MouseButton.RIGHT)}
              >
                <Text style={styles.toolBtnText}>Right Click</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.toolBtn, styles.scrollBtn]} onPress={() => handleScroll(120)}>
                <Ionicons name="chevron-up-outline" size={14} color={colors.textSecondary} />
                <Text style={styles.toolBtnText}>Scroll</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.toolBtn, styles.scrollBtn]} onPress={() => handleScroll(-120)}>
                <Ionicons name="chevron-down-outline" size={14} color={colors.textSecondary} />
                <Text style={styles.toolBtnText}>Scroll</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {showKeyboard && (
        <VirtualKeyboard
          onSendKey={handleSendKey}
          onClose={() => setShowKeyboard(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.backgroundElevated,
    paddingHorizontal: spacing.md,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  roomCodeBadge: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
  barBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.backgroundCard,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  barBtnText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.dangerBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  exitText: {
    color: '#FCA5A5',
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  canvasContainer: {
    flex: 1,
    position: 'relative',
  },
  restorePill: {
    position: 'absolute',
    right: 12,
    zIndex: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(17, 17, 20, 0.88)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  restoreText: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  bottomDeck: {
    backgroundColor: colors.backgroundElevated,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xs,
    gap: spacing.xs,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  deckRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  toolBtn: {
    flexDirection: 'row',
    gap: 5,
    backgroundColor: colors.backgroundCard,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flexBtn: {
    flex: 1,
  },
  modeBtn: {
    paddingHorizontal: 10,
  },
  miniBtn: {
    paddingHorizontal: 8,
    minWidth: 42,
  },
  scrollBtn: {
    paddingHorizontal: 10,
  },
  toolBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  toolBtnText: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  toolBtnTextActive: {
    color: colors.primaryText,
    fontWeight: typography.fontWeights.semibold,
  },
});
