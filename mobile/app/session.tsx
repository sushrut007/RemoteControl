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
  const [controlMode, setControlMode] = useState<ControlInputMode>('trackpad');
  const [sensitivity, setSensitivity] = useState<number>(1.35);

  const cursorRef = useRef<{ nx: number; ny: number }>({ nx: 32768, ny: 32768 });

  const previewBase64 = useSessionStore((s) => s.previewBase64);
  const streamWidth = useSessionStore((s) => s.streamWidth);
  const streamHeight = useSessionStore((s) => s.streamHeight);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);
  const controlState = useSessionStore((s) => s.controlState);
  const roomId = useSessionStore((s) => s.roomId);

  const isControlGranted = controlState === 'granted';

  // Automatically request remote control upon joining room so Desktop host can approve right away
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
    handleSendControl(ControlProtocol.packMouseButton(button, true, nx, ny));
    setTimeout(() => {
      handleSendControl(ControlProtocol.packMouseButton(button, false, nx, ny));
    }, 40);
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
    setControlMode((m) => (m === 'trackpad' ? 'direct' : 'trackpad'));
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
      {/* Top Floating Header with safe-area spacing */}
      <View style={[styles.topBar, { top: Math.max(insets.top, 12) }]}>
        <View style={styles.topBarLeft}>
          <Text style={styles.roomCodeBadge}>Room: {roomId || '---'}</Text>
          <StatusPill
            status={rtcConnected ? (isControlGranted ? 'granted' : 'connected') : 'connecting'}
            label={isControlGranted ? 'Controlling' : rtcConnected ? 'View Only' : 'Connecting...'}
          />
        </View>

        <TouchableOpacity onPress={handleLeaveSession} style={styles.exitBtn}>
          <Text style={styles.exitText}>Exit Room</Text>
        </TouchableOpacity>
      </View>

      {/* Interactive Remote Desktop Display with Trackpad / Direct Touch */}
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
      </View>

      {/* Bottom Floating Control Deck with safe-area spacing */}
      <View style={[styles.bottomDeck, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {/* Row 1: Session Controls & Input Mode */}
        <View style={styles.deckRow}>
          <TouchableOpacity
            style={[styles.toolBtn, isControlGranted && styles.toolBtnActive, styles.flexBtn]}
            onPress={handleToggleControl}
          >
            <Text style={[styles.toolBtnText, isControlGranted && styles.toolBtnTextActive]} numberOfLines={1}>
              {isControlGranted ? '✓ Granted' : '✋ Request Control'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolBtn, styles.modeBtn]}
            onPress={toggleControlMode}
          >
            <Text style={styles.toolBtnText}>
              {controlMode === 'trackpad' ? '🖱 Trackpad' : '👆 Direct Touch'}
            </Text>
          </TouchableOpacity>

          {controlMode === 'trackpad' && (
            <TouchableOpacity
              style={[styles.toolBtn, styles.miniBtn]}
              onPress={cycleSensitivity}
            >
              <Text style={styles.toolBtnText}>{sensitivity.toFixed(1)}x</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.toolBtn, showKeyboard && styles.toolBtnActive]}
            onPress={() => setShowKeyboard(!showKeyboard)}
          >
            <Text style={[styles.toolBtnText, showKeyboard && styles.toolBtnTextActive]}>
              ⌨ Keys
            </Text>
          </TouchableOpacity>
        </View>

        {/* Row 2: Dedicated Mouse Controls (Click & Scroll) */}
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

            <TouchableOpacity
              style={[styles.toolBtn, styles.scrollBtn]}
              onPress={() => handleScroll(120)}
            >
              <Text style={styles.toolBtnText}>▲ Scroll</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.toolBtn, styles.scrollBtn]}
              onPress={() => handleScroll(-120)}
            >
              <Text style={styles.toolBtnText}>▼ Scroll</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Virtual Keyboard Overlay */}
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
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 100,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(18, 26, 36, 0.92)',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  roomCodeBadge: {
    color: colors.primary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 1,
  },
  exitBtn: {
    backgroundColor: colors.dangerBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  exitText: {
    color: colors.danger,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  canvasContainer: {
    flex: 1,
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
    backgroundColor: colors.backgroundCard,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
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
    borderColor: colors.primary,
  },
  toolBtnText: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  toolBtnTextActive: {
    color: colors.primaryText,
    fontWeight: typography.fontWeights.bold,
  },
});
